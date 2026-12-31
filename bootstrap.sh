#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# agent-core bootstrap — initializes (or re-syncs) a consumer repository's
# vendored instructions from THIS repository at a pinned tag.
#
# It does six things, in order:
#   1. Resolves the layer set — `core` and `tooling` ALWAYS, plus whatever
#      `stack/<name>` layers --layers adds — and reads those layers' files out of
#      the pinned tag's git objects (`git ls-tree`, `git cat-file`); it never checks out the tag
#      as a working tree, so it is safe to run from any branch of this repo,
#      including a dirty one.
#   2. Copies every file of the selected layers to its mapped destination
#      under <target>/.claude/, stamping it with the VENDORED header (tag
#      substituted). Destination mapping (fixed, not configurable):
#        core/manifesto.md        -> .claude/manifesto.md
#        core/field-notes.md      -> .claude/field-notes.md
#        core/skills/<role>/SKILL.md -> .claude/skills/<role>/SKILL.md
#        core/agents/<role>.md    -> .claude/agents/<role>.md
#        stack/<name>/*           -> .claude/stack/<name>/*
#        (exception: the skill, agent and project_patterns template of each role
#        a layer declares in stack/<name>/layer.json land where a core role's
#        do — .claude/skills/<role>/SKILL.md, .claude/agents/<role>.md,
#        .claude/templates/project_patterns/<role>.md — and only there)
#        tooling/*              -> .claude/tooling/*
#        tooling/commands/*       -> .claude/commands/*
#        tooling/mods/*           -> .claude/skills/*
#      (the "core/" prefix is stripped away — its content lands directly
#      under .claude/ — while every other layer KEEPS its prefix, so its
#      content lands one level deeper, under .claude/stack/<name>/ or
#      .claude/tooling/. This asymmetry is the recorded destination mapping,
#      not a bug: it is what makes .claude/skills/… and .claude/agents/… read
#      naturally while still letting .claude/stack/ hold more than one stack
#      side by side, and .claude/tooling/ hold the executable layer. Two more
#      carve-outs on top of that: `tooling/commands/*` and `tooling/mods/*` do
#      NOT keep the `tooling/` prefix. Claude Code discovers slash commands
#      only at `.claude/commands/*.md`, and a project's mods only in their own
#      folders under `.claude/skills/`: product constraints, not project
#      choices.)
#      The VENDORED header is written in the target file's own comment syntax
#      ('#' for shell, '//' for JS, HTML comment for markdown) and goes after
#      a shebang or a markdown frontmatter block when there is one — a
#      vendored script must stay executable. One carve-out: `.txt` hook
#      payloads get NO header at all — that content is read verbatim into a
#      live session (a hook's stdout), so any header text would leak into
#      the visible transcript, and there is no comment syntax for plain text
#      that stays invisible there. Nothing is lost: the file is still hashed as-is
#      into the manifest below and still tracked by the drift guard; the
#      header was informational only. The executable bit itself is
#      carried both ways: a filesystem `chmod +x` (for a `core.filemode=true`
#      checkout) AND, when <target> is a git working tree, an explicit
#      `git add --chmod=+x` IN THE GIT INDEX (for a `core.filemode=false`
#      checkout — the default on a Windows clone — where git ignores the
#      on-disk bit entirely and a later `git add` would otherwise stage the
#      file as non-executable regardless of the chmod).
#   3. Computes the sha256 of every vendored file AS IT LIES ON DISK (header
#      included) and (re)writes <target>/.claude/instructions.yml: a
#      sha256sum(1)-compatible manifest (`sha256sum -c --strict` verifies it
#      directly — no yq/python needed anywhere, including in CI) plus a
#      `#`-comment header carrying the source repo, the pinned tag and the
#      layer set. `#`-prefixed lines are ignored by sha256sum -c, so the same
#      file both documents the pin AND is the machine-checkable manifest.
#   4. Idempotently wires the `tooling` layer (always vendored, see step 1)
#      into the consumer. Also seeds a SECOND agent-core MANAGED BLOCK, of the
#      same kind but in a different file — <target>/.gitattributes, carrying
#      the consumer's line-ending declaration (Task #398: nothing declares
#      line endings by default, so a single committed CRLF blob breaks a
#      Linux-image CI job outright rather than merely looking odd in a diff).
#      Same discipline as the .gitlab-ci.yml block below: insert when absent,
#      update in place when present, a consumer's own rules above and/or below
#      the block survive byte-for-byte, never renormalized (see
#      wire_gitattributes() for the exact content and the *.bat-line
#      per-target measurement). A THIRD agent-core MANAGED BLOCK, same
#      discipline again, seeds <target>/.gitignore with SIX entries:
#      `.claude/worktrees/` (Task #616, Issue #615: the Claude Code harness
#      materializes one linked git worktree per dispatched sub-session there,
#      throwaway per-checkout state that must never be committed);
#      `.claude/version-check-cache.json` (Task #637, Issue #635: the
#      version-check.cjs SessionStart hook's own per-checkout cache of the
#      last successful agent-core latest-tag lookup, likewise throwaway and
#      never committed); and `.claude/.version-check-cache.json.*.tmp`
#      (Task #637 rework round 1: that same hook's own leftover atomic-write
#      temp file on the rare path where its own best-effort cleanup could not
#      run either — see wire_gitignore()); plus, so the repository's own
#      "never commit these" rule is true in a consumer rather than merely
#      stated (Task #685, Issue #682): `temp_md/` (agent scratch/run state),
#      `.claude/secrets/` (per-role PAT files) and `.claude/agent_config.md`
#      (machine-local agent configuration).
#      The main managed block: an agent-core MANAGED BLOCK in <target>/.gitlab-ci.yml
#      carrying the agent-core-base-image-build job (builds the vendored base image
#      into the consumer's own registry when its tag is absent; the hidden template
#      it extends is the core fragment core/ci/container-image-build.yml, spliced
#      like any other fragment), the instructions-drift job AND the sync-instructions job (the
#      manual "sync button" — clones agent-core at a resolved tag and runs
#      that clone's tooling/apply.sh, then pushes the result and opens a
#      bump-MR; see tooling/sync-instructions.sh for the full contract), PLUS
#      every SELECTED LAYER'S OWN CI job fragments: any `<layer>/ci/*.yml` file
#      present at the pinned tag is spliced into the SAME managed block,
#      verbatim, right after those two jobs, in deterministic order (layer
#      order, then file name). No layer name is hardcoded anywhere in this
#      mechanism — `core`, `tooling` and every `stack/<name>` layer are
#      eligible alike, and a layer that ships no `ci/` directory simply
#      contributes nothing. Every top-level job a fragment defines MUST be
#      namespaced `<layer-basename>-` (the layer's own last path component,
#      e.g. `java-verify` for `stack/java`) — a fragment that violates this is
#      rejected. This is validated, together with the existing same-name-job
#      hard stop (now extended to fragment job names), entirely in the
#      preflight, BEFORE the first byte is written into the target — same
#      discipline as every other preflight check below. A fragment's own job
#      may ALSO `extends:` a PROJECT-OWNED HOOK named `.<job>-project` (Task
#      #120) — the channel a fragment has for anything a job-level
#      `variables:` string cannot express (a `services:` entry, extra
#      `rules:`/`tags:`, ...). Whichever such hooks the selected layers'
#      fragments actually reference (read back out of their own `extends:`
#      lines — no layer or job name hardcoded for this either) are seeded, as
#      a `.<job>-project:` / `  variables: {}` stub — the minimal value that
#      lints clean AND merges as a genuine no-op, confirmed live (Task #120):
#      a bare `.<job>-project: {}` is REJECTED by this GitLab CE's CI Lint
#      ("config can't be blank") even though the hook is never run as a
#      standalone job — OUTSIDE the managed block, in the consumer's OWN part
#      of `.gitlab-ci.yml` — and ONLY when that exact key is not already
#      there: a repeat run never duplicates it, and a hand-filled hook
#      survives verbatim. Presence detection reads nothing
#      but the consumer's own `.gitlab-ci.yml`; an `include:`d hook is never
#      resolved, by design. Dropping a layer from
#      --layers removes its jobs for free (the block is regenerated wholesale
#      on every run) and prunes its vendored `ci/*.yml` files for free too
#      (step 3's ordinary stale-file removal, same as any other file of a
#      dropped layer — no special-cased code needed for either), plus
#      the hook entries in <target>/.claude/settings.json pointing at the
#      vendored .claude/tooling/hooks/ scripts — plus, only while the opt-in
#      `stack/docs` layer's vendored hook file is on disk, its PostToolUse
#      docs-facts-impact.cjs entry (under .claude/stack/docs/tooling/hooks/,
#      removed again when the layer is deselected) — EXCEPT gitlab-fence.cjs and
#      its file-tool sibling gitlab-secrets-file-fence.cjs (#273), which are
#      wired only when the target itself has a committed .mcp.json
#      at its own git HEAD naming a determinable GitLab host (i.e. has
#      adopted tooling/mcp-gitlab/), and actively un-wired otherwise (#259
#      rework r2; the "determinable host" condition itself made exact, not
#      merely a non-empty mcpServers object, in #259 rework r3 — see
#      mcpJsonCommitted()'s own header comment in wire_settings_json() for
#      the full rationale: the fence must never arm over an operation with
#      no adopted replacement) — PLUS (#301) the SAME gating condition also
#      controls <target>/.claude/settings.json's own `enabledMcpjsonServers`
#      array: one `mcp-gitlab-<role>` entry per role in the SAME
#      tooling/mcp-gitlab/policy.cjs ROLES list step 6 below reads for
#      .mcp.json itself, added when armed and removed when not — merged, an
#      unrelated existing entry is never touched. This is what lets a
#      DISPATCHED sub-session (whose only GitLab channel is
#      tooling/mcp-gitlab/) skip the interactive ".mcp.json server: Pending
#      approval" prompt it has no way to answer — see
#      MCP-REG-12..14 for the one thing this array
#      alone does NOT cover (this machine's own one-time workspace-trust
#      decision for the target directory, which no file can seed) — PLUS the
#      retirement of the top-level subagentStatusLine key: removed only when its
#      command is exactly the one that ran the retired subagent-status-line.cjs,
#      never added or set (the VEN-ROW facts), PLUS the two Claude Code
#      notification keys (agentPushNotifEnabled, inputNeededNotifEnabled) and
#      the top-level model key, set to true / "opus" respectively ONLY when
#      the key is absent from the target's settings.json — an existing value
#      there (including an explicit `false`, or a non-opus model) is the
#      consumer's choice and is left untouched. All of this is
#      marker-delimited / key-scoped: a re-run replaces only what this script
#      wrote and never touches user content, and a re-run with no changes
#      rewrites nothing at all (a byte-identical no-op). Nothing is ever
#      fetched at CI time by instructions-drift — the single pin stays the
#      manifest; a GitLab `include: project: ... ref:` (a second,
#      independently drifting pin) is deliberately NOT emitted.
#      (sync-instructions is the one deliberate
#      exception: pressing that manual button does fetch agent-core over the
#      network, by design — that is the whole point of the button.)
#   5. Seeds the PROJECT-OWNED files of the vendored seams — the seam files
#      <target>/.claude/workflow_overrides.md and
#      <target>/.claude/project_params.md (plus
#      <target>/.claude/module-lifecycle_overrides.md, only when the opt-in
#      `stack/modules` layer is selected, and <target>/.claude/docs-facts.json,
#      only when the opt-in `stack/docs` layer is selected), one
#      <target>/.claude/skills/<role>/project_patterns.md per role,
#      <target>/.claude/AGENTS.md (from its own just-vendored template, same
#      never-overwrite contract, its fill-in preamble stripped the same way a
#      role's project_patterns.md is) and <target>/CLAUDE.md (the two-line
#      "@.claude/AGENTS.md" import — written directly, there is no template for
#      it) — but ONLY when a given destination does not already exist. They
#      are the project-side halves of the workflow seam (vendored half:
#      .claude/workflow.md), of the `stack/modules` layer's override seam
#      (vendored half: .claude/stack/modules/), of each role's own contract (vendored
#      half: .claude/skills/<role>/SKILL.md), and of the always-loaded contract
#      itself (AGENTS.md, loaded by CLAUDE.md, imports the vendored
#      manifesto.md as its Part 1), so: never overwritten (a re-sync must not
#      clobber a consumer's filled parameters, its recorded deviations, its
#      role-specific instances or its answered AGENTS.md), never listed in
#      instructions.yml, and therefore deliberately OUTSIDE the drift guard —
#      a consumer editing them must not turn its own pipeline red. Seeding is
#      what makes onboarding "one command and a working methodology": after a
#      first run the consumer already has the methodology, every role's
#      patterns file plus the filled "no deviations" overrides, and a loadable
#      AGENTS.md/CLAUDE.md pair, and
#      the only files left to answer are the parameters one, each role's
#      project_patterns.md, and AGENTS.md's Part 2 §1 (domain, stack) — CLAUDE.md
#      needs no answer at all.
#   6. GENERATES/MERGES <target>/.mcp.json — one mcp-gitlab-<role> server entry
#      per role in tooling/mcp-gitlab/policy.cjs's own ROLES list (read back
#      from the copy step 2 just vendored to <target>/.claude/tooling/mcp-gitlab/
#      policy.cjs, never a second hardcoded copy of that list), each launching
#      the CONSUMER's own vendored supervising wrapper (`node
#      .claude/tooling/mcp-gitlab/supervisor.cjs`, --mcp-server-path override
#      below — Task #498 changed the default from the bare `server.cjs` it
#      wraps, so a crash and a refusal both leave evidence,
#      MCP-DIAG-1..2) instead of the source
#      tree's bare `tooling/mcp-gitlab/supervisor.cjs` path a hand-copy would
#      leave behind (Task #290 — closes the exact class of manual transcription
#      #274 already caught, and the four env values a hand-written registration used to
#      ask a consumer to fix by hand: host, project id, role, secrets dir).
#      Coordinates (GitLab host + numeric project id) come from EITHER
#      --mcp-host/--mcp-project-id (both required together) OR, when neither is
#      given, <target>/.claude/project_params.md §1 — read only once that file
#      exists AND both values have already been filled past their `<...>`
#      placeholder form (a first bootstrap run seeds that file with
#      placeholders in the SAME run, per step 5 above, so a first run that
#      supplies no flags generates NOTHING here, honestly, rather than
#      guessing past an unanswered file). Neither source available: this step
#      SKIPS, prints why, and does not fail the run. An EXISTING .mcp.json is
#      MERGED, never clobbered — same discipline as wire_settings_json()'s
#      settings.json merge: any entry NOT named mcp-gitlab-<role> (a consumer's
#      own, unrelated MCP server) survives untouched, and for an entry that
#      already exists under one of OUR names, only its env's
#      MCP_GITLAB_HOST/MCP_GITLAB_PROJECT_ID/MCP_GITLAB_ROLE keys (plus
#      MCP_GITLAB_REPO_LABEL/MCP_GITLAB_SECRETS_DIR when a
#      --mcp-repo-label/--mcp-secrets-dir override is given, and
#      MCP_GITLAB_PROJECT_CONFIG ALWAYS — defaulting to
#      .claude/mcp-gitlab-config.json when --mcp-project-config is not given,
#      agent-core Task #578's "no opt-out" decision) are refreshed to the
#      coordinates just resolved — its own `command`/`args` are left exactly as they
#      already are, never rewritten on a later run. This is deliberate, not an
#      oversight: it is what lets THIS repository's OWN .mcp.json (source-tree
#      path, no `.claude/` prefix — the one deliberate case a consumer never
#      hits) survive its own self-re-vendor unweakened, with no separate flag
#      or special case needed for it. **What this step explicitly does NOT do,
#      and must never be made to do (Task #290's own hard constraint):** it
#      never commits the file, and the gitlab-fence.cjs / gitlab-secrets-file-
#      fence.cjs arming check in step 4 above keeps reading .mcp.json from git
#      HEAD, never the working tree this step just wrote — a generated-but-
#      uncommitted .mcp.json therefore does NOT arm the fence on the same run
#      that generated it. The honest sequence stays two passes: generate (this
#      step), commit, re-run (or `/sync-instructions`) to arm — printed here
#      rather than left for the consumer to infer, and never "solved" by
#      reading the working tree instead, which is exactly the weakening
#      MCP-FENCE-5 and MCP-FENCE-6 (the fail-closed host discovery) explain
#      the danger of.
#
# This script itself is NOT vendored into a consumer: it is the low-level
# vendoring engine and stays here in agent-core. What a consumer invokes is
# `tooling/apply.sh` (from the vendorable `tooling` layer), run out of a fresh
# clone of this repository AT THE TAG BEING APPLIED — the trampoline contract —
# and that script delegates the actual work back to this one. So the mechanics
# a consumer runs always come from the tag it is applying, never from `master`
# and never from a stale copy sitting in the consumer.
#
# Usage:
#   bootstrap.sh --target <consumer-repo-path> --tag <tag> \
#                [--layers <stack/name1,stack/name2,...>] \
#                [--source <agent-core-repo-path>] [--source-url <url>] \
#                [--mcp-host <url> --mcp-project-id <n>] \
#                [--mcp-repo-label <repo::name>] [--mcp-secrets-dir <path>] \
#                [--mcp-project-config <path>] [--mcp-server-path <path>]
#
#   --target   Path to the consumer repository's working copy (its .claude/
#              directory is created/updated in place; the root CLAUDE.md is
#              seeded there too, only when absent).
#   --layers   OPTIONAL, on a first run as well as on a re-sync: `core` and
#              `tooling` are vendored unconditionally, so this flag only ever
#              ADDS stack layers, e.g. "stack/java" (each name a one-level-
#              nested directory of this repository). Naming `core` and/or
#              `tooling` explicitly stays accepted and is deduplicated, so an
#              invocation — or a manifest `# layers:` line — written for an
#              earlier version keeps working unchanged. When the flag is
#              omitted the stack selection is read back from the target's
#              existing .claude/instructions.yml `# layers:` line (the manifest
#              is the record of what a consumer has selected); passing it
#              explicitly on a re-sync is how a stack layer is ADDED, and
#              equally how one is DROPPED — the value is the set you want, so a
#              layer left out of it is pruned. Dropping the LAST stack layer
#              takes an explicit `--layers core,tooling` (or `--layers core`,
#              the same thing after deduplication): an omitted or empty value
#              means "read the set from the manifest", never "the empty set",
#              so naming the implicit pair is the only spelling for "no stack
#              layers any more". The manifest keeps recording the full
#              EFFECTIVE set, the two implicit layers included.
#   --tag      The pinned tag to vendor from, e.g. v1.0.0. Must exist in
#              --source's git history (checked with `git rev-parse`).
#   --source   Path to this agent-core repository: an existing directory holding
#              either a working copy (a linked worktree counts — its `.git` is a
#              file, not a directory) or a bare clone. Only the pinned tag's
#              contents are read from it, never a checked-out file, which is why
#              a bare clone is enough. An empty value is rejected rather than
#              silently meaning "the current directory". Defaults to the
#              directory containing this script (so `./bootstrap.sh ...` run
#              from a checkout just works). Used only to read the pinned tag's
#              file contents (`git ls-tree`/`git cat-file`) — see --source-url
#              below for what is actually recorded in the manifest.
#   --source-url  The URL recorded on the instructions.yml `source:` line.
#              Defaults to this repository's canonical clean URL,
#              https://gitlab.com/kekrop-lab/agent-core/instructions.git .
#              Deliberately NOT derived from `git -C <source> remote get-url
#              origin`: an `origin` remote can carry a live embedded
#              credential, or (under an in-network CI rewrite) a host alias
#              that only resolves from inside a job container — neither
#              belongs in a file a consumer commits. Whatever ends up here —
#              the default or an explicit override — has any `user[:pass]@`
#              userinfo stripped before it is ever written (see below).
#   --mcp-host / --mcp-project-id  OPTIONAL, and only together: an explicit
#              GitLab host (no trailing /api) and numeric project id for step
#              6's <target>/.mcp.json generation, taking precedence over
#              <target>/.claude/project_params.md §1. Passing exactly one of
#              the pair is a usage error — a host from one source paired with a
#              project id from another is exactly the mismatched-coordinate
#              guess this step exists to rule out. Neither given: step 6 falls
#              back to project_params.md §1, and skips (printing why) when that
#              file is missing or its host/id are still `<...>` placeholders.
#   --mcp-repo-label  OPTIONAL. Sets MCP_GITLAB_REPO_LABEL on every generated
#              entry (e.g. `repo::your-repo`, project_params.md §2/§7). Omitted:
#              the key is left exactly as it already is on an existing entry,
#              and unset on a newly created one — it is read as optional by
#              tooling/mcp-gitlab/context.cjs, never required.
#   --mcp-secrets-dir  OPTIONAL. Sets MCP_GITLAB_SECRETS_DIR on every generated
#              entry, overriding the default each server resolves on its own
#              (.claude/secrets/gitlab, relative to the launching session's own
#              project root — see MCP-ID-4..6). Omitted: the key is
#              never set or touched at all; the default already resolves
#              correctly for the ordinary layout, in the main checkout and in
#              a worktree alike (project_params.md §3).
#   --mcp-project-config  OPTIONAL, and only for a NON-DEFAULT path. Sets
#              MCP_GITLAB_PROJECT_CONFIG on every generated entry — the path
#              to this project's own machine-readable config file
#              (policy.cjs's PROJECT_CONFIG_SCHEMA/loadProjectConfig, wired
#              at server startup by context.cjs's loadAndCacheProjectConfig(),
#              agent-core Task #565). Since Task #578, this variable is set
#              UNCONDITIONALLY on every generated/refreshed entry, flag or no
#              flag: omitted, it defaults to `.claude/mcp-gitlab-config.json`
#              (the same path step 5 below seeds from its own template) —
#              never left unset the way an omitted --mcp-repo-label/
#              --mcp-secrets-dir is. Absent OR present-but-still-`<...>`-form
#              is FATAL at every server's own startup (context.cjs's own file
#              header) — this flag exists only to point at a path other than
#              the default, never to opt back OUT of wiring the variable at
#              all; there is no opt-out (this Task's own "Decided by the
#              Architect" list).
#   --mcp-server-path  OPTIONAL. The `args[0]` path baked into a NEWLY CREATED
#              .mcp.json entry only — never rewritten on an entry that already
#              exists (see step 6 above). Defaults to
#              `.claude/tooling/mcp-gitlab/supervisor.cjs`, the path every
#              ordinary consumer's vendored copy of the supervising wrapper
#              lives at (Task #498 — it launches the actual `server.cjs`
#              sitting next to it, capturing its stderr and exit code/signal;
#              see MCP-DIAG-2 and MCP-REG-3). THIS
#              repository's own self-re-vendor (workflow_overrides.md §12)
#              needs no override at all: its .mcp.json already carries all
#              seven role entries at its own source-tree path
#              (`tooling/mcp-gitlab/supervisor.cjs`, no `.claude/` prefix), so
#              step 6 finds every entry already present and only ever
#              refreshes their env, never their args.
#
# Also read from the target, with no flag of its own: `.claude/project-layout.json`,
# the project-owned file whose `appRoot` key names the subfolder that holds the
# application sources. It is validated before anything is written (a bad file stops
# the run with exit 1 and the target untouched), a non-root value is recorded as one
# `# app-root: <value>` line of .claude/instructions.yml, and the token `@app-root/`
# in a layer CI fragment is replaced with it while the fragment is spliced into
# .gitlab-ci.yml. This script never writes the file. Without it (or with `.`) the
# manifest and the CI block are byte-identical to a run without the feature.
#
# Requires: bash, git, sha256sum, awk, sort, mktemp — all present on a stock
# Git-Bash (Windows) or any Linux box with git + coreutils. Plus `node`,
# unconditionally: the `tooling` layer is always vendored, its settings.json
# wiring is a JSON read-merge-write that must not be attempted with sed/awk,
# and node is what runs the hooks that wiring installs (it also splits the batched
# blob read of the vendoring loop into files). `curl` is NOT used by
# this script at all — it is the consumer's next step (provision-tracker.sh)
# that needs it.
#
# All of that is verified by the toolchain preflight below, BEFORE the first
# byte is written into <target>, in ONE pass that reports EVERY missing tool
# (one line each, naming what that tool is for) instead of stopping at the
# first; a missing `curl` is a warning there, not a failure. Missing tools are
# reported, never installed: a vendoring script driving per-OS package managers
# under sudo is the wrong trust boundary — this one writes inside --target and
# nothing else, so the report is the whole of the help it gives.
# ---------------------------------------------------------------------------
set -euo pipefail

usage() {
  sed -n '/^# Usage:/,/^# Requires:/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

TARGET=""
LAYERS=""
TAG=""
SOURCE_REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_URL_ARG=""
MCP_HOST_ARG=""
MCP_PROJECT_ID_ARG=""
MCP_REPO_LABEL_ARG=""
MCP_SECRETS_DIR_ARG=""
MCP_PROJECT_CONFIG_ARG=""
MCP_SERVER_PATH_ARG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --layers) LAYERS="$2"; shift 2 ;;
    --tag) TAG="$2"; shift 2 ;;
    --source) SOURCE_REPO="$2"; shift 2 ;;
    --source-url) SOURCE_URL_ARG="$2"; shift 2 ;;
    --mcp-host) MCP_HOST_ARG="$2"; shift 2 ;;
    --mcp-project-id) MCP_PROJECT_ID_ARG="$2"; shift 2 ;;
    --mcp-repo-label) MCP_REPO_LABEL_ARG="$2"; shift 2 ;;
    --mcp-secrets-dir) MCP_SECRETS_DIR_ARG="$2"; shift 2 ;;
    --mcp-project-config) MCP_PROJECT_CONFIG_ARG="$2"; shift 2 ;;
    --mcp-server-path) MCP_SERVER_PATH_ARG="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

# --mcp-host / --mcp-project-id are a pair, not two independent flags: one
# given without the other would pair a host from one source with a project id
# from another (a flag here, project_params.md §1 there) — precisely the
# mismatched-coordinate guess step 6 exists to rule out. Checked here, before
# the --target/--tag preflight below, rather than sandwiched between it and
# the TARGET canonicalization line that follows it: those two lines are
# tests/bootstrap-target-resolution.test.sh's own extraction anchors
# (Task #275), and anything inserted between them becomes part of what that
# oracle sources in a subshell that sets neither $MCP_HOST_ARG nor
# $MCP_PROJECT_ID_ARG — verified empirically, that ordering breaks the
# sibling oracle with "unbound variable" the moment this check is put there.
if { [ -n "$MCP_HOST_ARG" ] && [ -z "$MCP_PROJECT_ID_ARG" ]; } || \
   { [ -z "$MCP_HOST_ARG" ] && [ -n "$MCP_PROJECT_ID_ARG" ]; }; then
  echo "ERROR: --mcp-host and --mcp-project-id must be given together (or not at all)" >&2
  exit 1
fi

[ -n "$TARGET" ] || { echo "ERROR: --target is required" >&2; exit 1; }
[ -n "$TAG" ]    || { echo "ERROR: --tag is required" >&2; exit 1; }
[ -d "$TARGET" ] || { echo "ERROR: target repo not found: $TARGET" >&2; exit 1; }

# Canonicalize --target to an absolute path HERE, once, rather than at each
# call site (Task #275). A relative --target — the exact form README shows,
# `--target .` — reads correctly everywhere else in this script only because
# bash resolves it against ITS OWN cwd, which never changes for the life of
# this process: string concatenation ("$TARGET/...") and a `$(cd "$TARGET"
# && ...)` subshell both stay correct regardless. It silently breaks exactly
# one consumer, downstream: wire_settings_json() passes $TARGET as argv[3]
# into a throwaway Node script run as a SEPARATE process from a SEPARATE
# directory (a mktemp file, normally under the OS temp dir). Node's own
# require() resolves a relative specifier against the CALLING FILE's own
# directory, never against this script's cwd — and a value with no leading
# "./"/"../" (what `path.join(".", ...)` collapses "." down to) is not even
# treated as relative at all, it is looked up as a bare module name in
# node_modules and fails to resolve. Either shape makes require() throw,
# mcpJsonCommitted() silently reports "not adopted", and the arming check
# prints NOT wired for a consumer whose committed .mcp.json is perfectly
# correct — the #275 defect. Canonicalizing TARGET itself, once, here, means
# every later consumer — shell-side and the one Node subprocess alike — sees
# the same absolute value, so no call site has to defend itself individually
# the way seed_claude_md() below already had to (its own local `$(cd
# "$TARGET" && pwd)`, kept only for its own CLAUDE.md-heading-text concern,
# not because it is still load-bearing for anything else once TARGET itself
# is canonical). `[ -d "$TARGET" ]` just above already guarantees this `cd`
# cannot fail.
TARGET="$(cd "$TARGET" && pwd)"

# ---------------------------------------------------------------------------
# Preflight, part 1 — the external toolchain.
#
# Every tool this script (and the tooling layer it always vendors) shells out
# to is verified HERE: before --source is probed, before the tag is resolved,
# and long before the first byte is written into the target. Three properties
# are deliberate.
#
# ORDER — this runs before the `git -C "$SOURCE_REPO" rev-parse` probes just
# below, because with git missing those probes fail exactly as they do for a
# bad path, and the script would blame the value the user typed ("--source is
# not a git repo") for a tool the machine simply does not have. It runs AFTER
# the usage checks above for the mirror-image reason: answering a mistyped
# --target with "install node" is just as misleading.
#
# ONE PASS — every missing tool is reported and the script exits once, at the
# end. Stopping at the first turns a single fix into install → re-run → next
# error → install → re-run; the whole point of a preflight is that one run
# tells you everything the machine is missing.
#
# NO AUTO-INSTALL, by design and not by omission — per-OS package managers,
# sudo and network side effects are the wrong trust boundary for a script whose
# entire mandate is to write inside --target. The report is the whole of the
# help.
#
# The probe list is the set of genuinely separate installs: git, bash, node,
# coreutils (probed through sha256sum — the member this script and the drift
# guard actually depend on) and curl. The remaining helpers (awk, sort, mktemp,
# grep, sed, tr, cmp, comm) come with any environment that can run this script
# at all, so probing them one by one would lengthen the report without naming a
# failure anybody hits.
# ---------------------------------------------------------------------------
MISSING_TOOLS=0

# Reports, never exits: the accumulated count is what decides, once every tool
# has been probed. That is the whole mechanism behind the one-pass report.
check_tool() {
  local tool="$1" hint="$2"
  if command -v "$tool" >/dev/null 2>&1; then
    return 0
  fi
  echo "ERROR: missing prerequisite: $tool — $hint" >&2
  MISSING_TOOLS=$((MISSING_TOOLS + 1))
}

preflight_tools() {
  check_tool git \
    "reads the pinned tag's file contents out of --source (git ls-tree / git cat-file); there is no download path"
  check_tool bash \
    "must be resolvable on PATH, not merely be the shell you are in: this script's shebang is #!/usr/bin/env bash, and tooling/apply.sh and the CI sync job invoke it as 'bash bootstrap.sh'"
  check_tool sha256sum \
    "hashes every vendored file into .claude/instructions.yml, which the drift guard re-checks with 'sha256sum -c --strict' (coreutils)"
  check_tool node \
    "wires the always-vendored tooling layer's hooks into .claude/settings.json (a JSON read-merge-write, never sed/awk) and runs those hooks afterwards; it also splits the batched blob read of the vendoring loop into files"

  # curl is a WARNING and never a hard stop: nothing in this script calls it.
  # It is the consumer's NEXT step that does — tooling/provision-tracker.sh
  # creates the label vocabulary over the GitLab REST API — so a machine
  # without curl can still vendor a correct .claude/ today and install it
  # before provisioning. Failing the whole bootstrap over a tool it never
  # invokes would block work that is genuinely unaffected.
  if ! command -v curl >/dev/null 2>&1; then
    echo "WARNING: missing (not fatal): curl — .claude/tooling/provision-tracker.sh needs it to create the label vocabulary over the GitLab API; vendoring itself never calls curl" >&2
  fi

  if [ "$MISSING_TOOLS" -gt 0 ]; then
    echo "ERROR: $MISSING_TOOLS prerequisite(s) missing (every one of them listed above) — nothing has been written to $TARGET" >&2
    echo "       Install them and re-run. This script never installs anything itself: it writes inside --target and nothing else." >&2
    exit 1
  fi
}

preflight_tools

# --source is validated in two steps, and the ORDER is load-bearing.
#
# First: it must name an existing directory — the same cheap test applied to
# TARGET just above. This test cannot come after the git probe, because `git -C
# ""` is a documented no-op ("If <path> is present but empty, e.g. -C '', then
# the current working directory is left unchanged"): with an empty --source the
# probe, and then every read below (`rev-parse <tag>`, `ls-tree`, `git cat-file`),
# would run against whatever repository the CALLER happens to be standing in,
# while the manifest still attests agent-core's source URL — a silent success on
# foreign content, which is worse than any loud failure this script can produce.
# `[ -d ]` closes that hole because an empty string is not a directory, and it
# closes it without depending on the current directory itself. Canonicalizing
# the value instead would NOT close it: bash's `cd ""` succeeds and stays put,
# so `$(cd "$SOURCE_REPO" && pwd)` turns an empty --source into the caller's cwd
# — the identical trap, one layer down. Nothing legitimate is rejected: a
# working copy, a linked worktree, a submodule and a bare clone are all
# directories.
#
# Second: "is this a working copy of a git repository?" is a question only git
# can answer, so ask git rather than stat'ing `.git` — in a linked worktree (and
# in a submodule) `.git` is a FILE carrying a `gitdir:` pointer, not a directory,
# so a `-d .git` test rejects a perfectly valid source, and running from a
# worktree is an ordinary working mode. A `-e .git` test would fix that one case
# but accept a stray `.git` file whose pointer no longer resolves, deferring the
# failure to a later and far more confusing error ("tag not found"). Asking git
# also accepts a bare clone, which the `git cat-file` / `git ls-tree` reads below are
# perfectly happy with. Same idiom as the TARGET probe just below.
[ -n "$SOURCE_REPO" ] || { echo "ERROR: --source is empty; pass a path (an empty value would read the current directory, not agent-core)" >&2; exit 1; }
[ -d "$SOURCE_REPO" ] || { echo "ERROR: --source directory not found: $SOURCE_REPO" >&2; exit 1; }
git -C "$SOURCE_REPO" rev-parse --git-dir >/dev/null 2>&1 \
  || { echo "ERROR: --source is not a git repo: $SOURCE_REPO" >&2; exit 1; }

# Whether $TARGET is itself a git working tree. Used below to also set the
# executable bit IN THE GIT INDEX for vendored files that need it (a
# `core.filemode=false` checkout — the default on a Windows clone — silently
# ignores the filesystem `chmod +x` when anything later stages the file, so
# the bit never reaches the index unless it is set there explicitly). This
# never turns "no git target" into a hard error: a target that happens not to
# be a git repo just keeps the filesystem-only behavior this script always had.
TARGET_IS_GIT=0
git -C "$TARGET" rev-parse --is-inside-work-tree >/dev/null 2>&1 && TARGET_IS_GIT=1

MANIFEST_REL=".claude/instructions.yml"
MANIFEST_ABS="$TARGET/$MANIFEST_REL"

# tooling/apply.sh names a file in AGENT_CORE_WRITTEN_FILE to learn what this run wrote, so that it never takes
# a person's concurrent change for its own. A line is "<state><TAB><path>": a sha256, "gone", "pending" (about to
# be written), "kept" (not written after all) or "theirs" (someone had changed it before this run rewrote it).
# Every new write of a target file goes through here, and under a path of apply.sh's SYNC_PATHS.
journal() { [ -z "${AGENT_CORE_WRITTEN_FILE:-}" ] || printf '%s\t%s\n' "$1" "$2" >> "$AGENT_CORE_WRITTEN_FILE"; }
content_id() {
  local sum
  [ -f "$TARGET/$1" ] || { echo gone; return 0; }
  sum="$(sha256sum < "$TARGET/$1")"
  echo "${sum%% *}"
}
journaled() { # <path relative to the target> <command that may write it> [args...]
  local rel="$1" before after dirty=0
  shift
  [ -n "${AGENT_CORE_WRITTEN_FILE:-}" ] || { "$@"; return; }
  before="$(content_id "$rel")"
  if [ "$TARGET_IS_GIT" -eq 1 ] && git -C "$TARGET" rev-parse --verify --quiet HEAD >/dev/null; then
    git -C "$TARGET" diff --quiet HEAD -- "$rel" || dirty=1
  fi
  journal pending "$rel"
  "$@"
  after="$(content_id "$rel")"
  if [ "$after" = "$before" ]; then
    journal kept "$rel"
  else
    [ "$dirty" = 0 ] || journal theirs "$rel"
    journal "$after" "$rel"
  fi
}

# --layers is optional everywhere, including on a first run: the manifest
# already records which layers this consumer selected, and re-deriving it from
# there is what lets a trampoline call this with nothing but --target and
# --tag. On a first run there is no manifest and nothing to read — which is no
# longer an error, because the two layers that make a consumer work at all are
# implicit (see below); only a stack selection can be lost that way, and a
# stack layer is exactly what --layers is for.
LAYERS_EXPLICIT=0
if [ -n "$LAYERS" ]; then LAYERS_EXPLICIT=1; fi
if [ -z "$LAYERS" ] && [ -f "$MANIFEST_ABS" ]; then
  LAYERS="$(awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST_ABS" | tr -d '\r')"
  [ -n "$LAYERS" ] && echo "Layer set read from $MANIFEST_REL: $LAYERS"
fi

# `# agent-layers:` (agent-core Task #652, stack/java's own consumer-side
# sync feature — stack/java/tooling/agent-layers-sync.sh) is CONSUMER-OWNED
# data living inside a file this script otherwise regenerates wholesale
# below: a comma-separated groupId:artifactId list, no version, naming
# which third-party "agent-layer" artifacts that script keeps
# .claude/stack/<artifactId>/ in sync with. This script never computes or
# validates it — it only has to carry it forward UNCHANGED across every
# re-vendor, the same "read the old line before the manifest is overwritten"
# shape --layers itself uses just above, so a consumer's own declared list
# survives a re-sync with nothing to remember to re-type. Absent (no such
# line, or the manifest itself does not exist yet, e.g. a first run) is not
# an error: the feature is simply off for a consumer that has never opted
# in, and stays off.
AGENT_LAYERS_LINE=""
if [ -f "$MANIFEST_ABS" ]; then
  AGENT_LAYERS_LINE="$(awk '/^#[[:space:]]*agent-layers:/ { sub(/^#[[:space:]]*agent-layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST_ABS" | tr -d '\r')"
fi

# `core` and `tooling` are NOT a choice, and the script no longer pretends they
# are: `core` is the behavioral contract every role loads, and `tooling` is
# what makes that contract enforceable rather than advisory — the
# session-hygiene hook IS the mechanical enforcement of one-session-one-role,
# and the drift guard is what keeps the vendored copy honest. A consumer left
# without them gets instructions that nothing checks. So the effective set is
# always those two plus whatever stack layers were requested; `core` and/or
# `tooling` named explicitly are deduplicated rather than rejected, which is
# what keeps every pre-existing invocation and every pre-existing manifest
# `# layers:` line working unchanged.
#
# The order is fixed (the implicit two first, requested layers after) instead
# of as-given, so the same selection expressed two ways — no flag,
# "core,tooling", "tooling,core" — yields the identical `# layers:` line and
# therefore a byte-identical manifest.
#
# One consequence, deliberate: the per-layer existence preflight below now
# covers `tooling` on every run, so vendoring from a tag that predates that
# layer fails there instead of silently producing a consumer with no drift
# guard and no hooks.
LAYERS_EFFECTIVE="core,tooling"
if [ -n "$LAYERS" ]; then
  IFS=',' read -r -a REQUESTED_ARR <<< "$LAYERS"
  for LAYER in "${REQUESTED_ARR[@]}"; do
    [ -n "$LAYER" ] || continue
    case ",$LAYERS_EFFECTIVE," in
      *",$LAYER,"*) continue ;;
    esac
    LAYERS_EFFECTIVE="$LAYERS_EFFECTIVE,$LAYER"
  done
fi
LAYERS="$LAYERS_EFFECTIVE"

# The markers delimiting the agent-core managed block in the consumer's
# .gitlab-ci.yml. Defined up here because the target-side preflight below reads
# them too (a half-deleted block is a hard stop), not just the wiring step that
# writes them.
CI_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"
CI_END="# <<< agent-core managed block (bootstrap.sh) <<<"

# The tag of the agent-core-base image the managed block's jobs run on and its build job builds. It is the
# tag of core/images/agent-core-base/Dockerfile, raised together with that file and with every other
# reference to it (fact TOOL-IMG-7); tests/ci-tool-images.test.sh keeps it equal to the tag of this
# repository's own build job of the same image.
BASE_IMAGE_TAG="2"

# The same convention, a second file (Task #398): the markers delimiting the
# agent-core managed block in the consumer's .gitattributes. Nothing declares
# line endings by default, so a single committed CRLF blob breaks a
# Linux-image CI job outright rather than merely looking odd in a diff. This
# reuses the exact marker text AND the exact insert-or-update-in-place
# discipline CI_BEGIN/CI_END already established for .gitlab-ci.yml — a
# second file, deliberately never a second mechanism (see
# strip_managed_block()/wire_gitattributes() below).
GITATTR_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"
GITATTR_END="# <<< agent-core managed block (bootstrap.sh) <<<"

# The same convention again, a THIRD file (Task #616, Issue #615 half 1): the
# markers delimiting the agent-core managed block in the consumer's
# .gitignore. `.gitignore` syntax uses the identical `#`-comment form, so the
# exact same marker text still works unchanged there. One mechanism
# (strip_managed_block(), wire_gitignore() below), never a third one.
GITIGNORE_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"
GITIGNORE_END="# <<< agent-core managed block (bootstrap.sh) <<<"

# Strips the marker-delimited managed block — delimited by $2 (begin marker) /
# $3 (end marker) — out of $1 (a file that may not exist yet), writing what
# remains to $4. Shared by every marker-delimited block this script manages
# (.gitlab-ci.yml via CI_BEGIN/CI_END, .gitattributes via
# GITATTR_BEGIN/GITATTR_END, Task #398) — one stripping mechanism, not one per
# file. Marker matching strips a trailing CR on both sides: a consumer whose
# file is stored with CRLF is entirely normal, and on a Linux runner an
# exact-string comparison would miss the script's OWN markers — leaving the
# old block in place and appending a second one on every sync.
#
# -v BINMODE=3 below (rework, Task #398): on Windows Git-Bash gawk (the
# MSYS2 build shipped with Git for Windows), the PC port opens files in
# text-translation mode by default, so $0 for a foreign CRLF-terminated
# line has ALREADY had its trailing CR stripped before this script's own
# sub(/\r$/, "", line) ever runs — printing that $0 for a preserved
# (non-managed) line then silently rewrites it from CRLF to LF, corrupting
# exactly the byte-for-byte guarantee this function exists to uphold.
# BINMODE=3 forces gawk to open both stdin and stdout in binary mode on
# that port, so $0 carries the CR through untouched and the explicit
# sub() below is the only place it is ever stripped (for the script's OWN
# markers, matched CR-insensitively either way). Confirmed a no-op
# elsewhere: real gawk's BINMODE only affects the DOS/Windows port, and
# busybox awk (the alpine:3.20 CI image) silently ignores an unrecognized
# -v variable.
strip_managed_block() {
  local src="$1" begin="$2" end="$3" out="$4"
  if [ -f "$src" ]; then
    awk -v BINMODE=3 -v b="$begin" -v e="$end" '
      { line = $0; sub(/\r$/, "", line) }
      line == b { skip = 1; next }
      line == e { skip = 0; next }
      !skip     { print }
    ' "$src" > "$out"
  else
    : > "$out"
  fi
}

# The consumer's .gitlab-ci.yml minus the agent-core managed block, written to
# $2. A thin CI_BEGIN/CI_END-bound wrapper over strip_managed_block() above,
# kept so every existing call site below stays unchanged.
ci_strip_managed_block() {
  strip_managed_block "$1" "$CI_BEGIN" "$CI_END" "$2"
}

# Preflight, part 2 — what the `tooling` layer needs from the TARGET's own
# state (the external toolchain it needs, `node` included, was verified by
# preflight_tools() above, together with every other prerequisite). Verified
# HERE — before the first byte is written into the consumer. A check that fires
# later (from inside the wiring step) leaves a half-wired repo behind: layers
# and manifest rewritten, .gitlab-ci.yml already touched, and under
# tooling/apply.sh a dirty tree on a freshly created branch with no commit.
#
# These two conditions stay separate from the toolchain report above rather
# than joining its one-pass list: they are not "install this and re-run", they
# are edits the operator has to make in this repository, and each of them ends
# the run with a paragraph of instructions of its own.
preflight_tooling() {
  local ci_abs="$TARGET/.gitlab-ci.yml" remainder

  if [ -f "$ci_abs" ]; then
    # Refuse to guess if the block was half-deleted: with a begin marker and no
    # end marker, stripping "the block" would eat the rest of the file.
    if grep -Fxq "$CI_BEGIN" < <(tr -d '\r' < "$ci_abs") \
       && ! grep -Fxq "$CI_END" < <(tr -d '\r' < "$ci_abs"); then
      echo "ERROR: $ci_abs has the agent-core begin marker but no end marker;" >&2
      echo "       restore or remove the block by hand, then re-run." >&2
      exit 1
    fi

    # A job of the same name OUTSIDE the managed block is a hard stop, not
    # something to merge or to quietly override. GitLab accepts a duplicated
    # top-level job name without any error or warning and simply keeps the LAST
    # definition — so, the block being appended last, this sync would silently
    # delete the consumer's own job (its `rules:`, its image and all) while the
    # file still visibly contains both. Every consumer predating the tooling
    # layer (or predating the sync-instructions job within it) may have such a
    # job; removing/renaming it is part of that consumer's bump, and the sync
    # must never decide it on the consumer's behalf. Checked for both managed
    # job names, not just instructions-drift.
    remainder="$(mktemp)"
    ci_strip_managed_block "$ci_abs" "$remainder"
    for job in agent-core-base-image-build instructions-drift sync-instructions .agent-core-stage; do
      if grep -qE "^${job}:" < <(tr -d '\r' < "$remainder"); then
        rm -f "$remainder"
        echo "ERROR: $ci_abs already defines its own '$job' job outside the" >&2
        echo "       agent-core managed block. GitLab would silently keep only one of the two" >&2
        echo "       definitions, so this sync refuses to guess and has written nothing." >&2
        echo "       Remove (or rename) the consumer's own job — the managed block replaces it" >&2
        echo "       with a vendored .claude/tooling/ script — and re-run." >&2
        exit 1
      fi
    done
    rm -f "$remainder"
  fi
}

preflight_tooling

# Same "refuse to guess" half-deleted-block check as preflight_tooling()
# above, mirrored for .gitattributes' own managed block (Task #398): a begin
# marker with no matching end marker means the block was hand-edited into a
# broken state, and stripping "the block" would silently eat the rest of the
# file. No job-name-collision leg here — .gitattributes has no equivalent
# "same top-level key wins silently" hazard the CI file has.
preflight_gitattributes() {
  local gitattr_abs="$TARGET/.gitattributes"

  if [ -f "$gitattr_abs" ]; then
    if grep -Fxq "$GITATTR_BEGIN" < <(tr -d '\r' < "$gitattr_abs") \
       && ! grep -Fxq "$GITATTR_END" < <(tr -d '\r' < "$gitattr_abs"); then
      echo "ERROR: $gitattr_abs has the agent-core begin marker but no end marker;" >&2
      echo "       restore or remove the block by hand, then re-run." >&2
      exit 1
    fi
  fi
}

preflight_gitattributes

# Same "refuse to guess" half-deleted-block check as preflight_tooling()/
# preflight_gitattributes() above, mirrored a third time for .gitignore's own
# managed block (Task #616, rework round 1 — the Reviewer's own Major
# finding on MR !661: wire_gitignore() reuses strip_managed_block() and is
# exposed to the identical half-deleted-block hazard, but nothing preflighted
# it). No job-name-collision leg here either — same reasoning as
# preflight_gitattributes().
preflight_gitignore() {
  local gitignore_abs="$TARGET/.gitignore"

  if [ -f "$gitignore_abs" ]; then
    if grep -Fxq "$GITIGNORE_BEGIN" < <(tr -d '\r' < "$gitignore_abs") \
       && ! grep -Fxq "$GITIGNORE_END" < <(tr -d '\r' < "$gitignore_abs"); then
      echo "ERROR: $gitignore_abs has the agent-core begin marker but no end marker;" >&2
      echo "       restore or remove the block by hand, then re-run." >&2
      exit 1
    fi
  fi
}

preflight_gitignore

git -C "$SOURCE_REPO" rev-parse "$TAG" >/dev/null 2>&1 \
  || { echo "ERROR: tag '$TAG' not found in $SOURCE_REPO" >&2; exit 1; }

# Preflight — the target's own `.claude/project-layout.json` (the TOOL-ROOT facts): the project-owned file whose
# `appRoot` key names the directory that holds the application sources. Read and validated HERE, before the
# first byte is written, so a bad file stops the run with the target untouched. Only the FORM of the value is
# checked (the directory may be created in the same change that adds the file). The validation is the module
# the pinned tag ships, loaded like layer-roles.cjs: one parser, never a second copy in shell. A target without
# the file never reaches node, so nothing changes for it, and a tag that predates the module still works for it.
# APP_ROOT_VALUE stays empty for the repository root (an absent file, an absent key or "."): that is what keeps
# the manifest and the CI block byte-identical to a run without the feature. Otherwise it holds the validated
# value, a relative path of [A-Za-z0-9._/-] only, which is why it is safe to write into the manifest and to
# splice into CI text below.
APP_ROOT_VALUE=""
preflight_app_root() {
  local layout="$TARGET/.claude/project-layout.json" pl_js out
  [ -e "$layout" ] || return 0
  pl_js="$(mktemp)"
  if ! git -C "$SOURCE_REPO" show "$TAG:tooling/project-layout.cjs" > "$pl_js" 2>/dev/null; then
    rm -f "$pl_js"
    echo "ERROR: $layout exists but tooling/project-layout.cjs is missing at tag $TAG, so the file cannot be validated — use a tag that ships it, or delete the file; nothing has been written to $TARGET" >&2
    exit 1
  fi
  if ! out="$(node "$pl_js" value --file "$layout")"; then
    rm -f "$pl_js"
    echo "       Nothing has been written to $TARGET." >&2
    exit 1
  fi
  rm -f "$pl_js"
  out="${out%$'\r'}"
  if [ "$out" != "." ]; then APP_ROOT_VALUE="$out"; fi
}
preflight_app_root

# Preflight: EVERY selected layer must exist (and be non-empty) at the pinned
# tag BEFORE the first byte is written into the target — same "has written
# nothing yet" discipline as preflight_tooling() above. Checked inside the copy
# loop instead, a failure on the second layer would fire only after the first
# layer had already been rewritten at the (possibly mistyped) tag, leaving the
# consumer with mixed-tag content and a manifest that no longer matches
# anything.
#
# CAPTURE INTO A VARIABLE FIRST — never `git ... | grep -q .` directly (#392).
# Measured empirically, on the real revendor-rehearsal CI job the first time
# this script's own `--tag HEAD` path ever ran inside a Linux CI container
# against a layer with real content (35 files for `core`): with `set -o
# pipefail` active (this script's own top-of-file setting) and GNU grep's own
# `-q` flag, grep closes its stdin and exits the INSTANT it sees the first
# matching byte — before `git ls-tree` has finished writing the rest of its
# (here, 35-line) output — and git's own write then fails with SIGPIPE
# (exit 141, "broken pipe"). `pipefail` reports the pipeline's exit status as
# the WORST of every stage, so that 141 wins even though grep itself found a
# match and would have said "yes, non-empty" — the layer reads as empty when
# it is not. This is a genuine, pre-existing bootstrap.sh defect, invisible
# until a real multi-file `--tag HEAD` run against a real layer actually hit
# the timing window (a local, non-piped diagnostic of the identical `git
# ls-tree` call in the same session — output redirected to a file, never
# piped to `grep -q` — returned exit 0 with all 35 lines intact, isolating
# the pipe interaction, not the git command itself, as the cause). Capturing
# into a shell variable first and testing that string removes the pipe (and
# therefore the SIGPIPE race) entirely — the fix, not a workaround for one
# git behaves differently.
# ---------------------------------------------------------------------------
# Preflight, part 3a — the layers a selected layer requires (`requires` key of
# its `layer.json` manifest, VEN-LREQ-*). The requested set is resolved into
# the EFFECTIVE set here, before the existence check below, the role plan and
# every other step that consumes the layer set, so all of them see one set and
# none can tell how a layer got in. An unknown or malformed requirement, a
# cycle, or an explicit selection that drops a layer a kept layer requires
# stops the run with the target untouched. The module reading the manifests is
# vendored from the tag (one parser); a tag that predates it has no manifests,
# so there is nothing to resolve and the set is used as given.
# ---------------------------------------------------------------------------
resolve_layer_requirements() {
  local lr_js out line current_args=() current_line="" first=1
  lr_js="$(mktemp)"
  if ! git -C "$SOURCE_REPO" show "$TAG:tooling/layer-roles.cjs" > "$lr_js" 2>/dev/null; then
    rm -f "$lr_js"
    return 0
  fi
  # The orphaning check compares against what the target vendors NOW; read before the manifest is rewritten.
  if [ "$LAYERS_EXPLICIT" = 1 ]; then
    if [ -f "$MANIFEST_ABS" ]; then
      current_line="$(awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST_ABS" | tr -d '\r')"
    fi
    current_args=(--current "$current_line")
  fi
  if ! out="$(node "$lr_js" resolve --source "$SOURCE_REPO" --tag "$TAG" --layers "$LAYERS" ${current_args[@]+"${current_args[@]}"})"; then
    rm -f "$lr_js"
    echo "       Nothing has been written to $TARGET." >&2
    exit 1
  fi
  rm -f "$lr_js"
  while IFS= read -r line; do
    line="${line%$'\r'}"
    if [ "$first" = 1 ]; then
      LAYERS="$line"
      first=0
      continue
    fi
    case "$line" in
      auto$'\t'*)
        line="${line#auto$'\t'}"
        echo "Layer ${line%%$'\t'*} auto-included: required by ${line#*$'\t'}"
        ;;
    esac
  done <<< "$out"
}
resolve_layer_requirements

IFS=',' read -r -a LAYER_ARR <<< "$LAYERS"
for LAYER in "${LAYER_ARR[@]}"; do
  [ -n "$LAYER" ] || continue
  LAYER_FILES="$(git -C "$SOURCE_REPO" ls-tree -r --name-only "$TAG" -- "$LAYER")"
  if [ -z "$LAYER_FILES" ]; then
    # The message names the source too: `rev-parse --git-dir` walks UP from
    # --source, so a --source pointing INSIDE a work tree (e.g. <repo>/core)
    # passes both checks above and fails here instead — with the tag resolved
    # but the layer pathspec resolved relative to that subdirectory. Printing
    # the path that was searched is what tells the reader the tag is fine and
    # --source is not.
    echo "ERROR: layer '$LAYER' is empty (or does not exist) at tag $TAG in $SOURCE_REPO — nothing has been written" >&2
    exit 1
  fi
  # A file name the manifest cannot carry is refused here, before anything is written. The manifest is
  # a `sha256sum -c --strict` file: GNU sha256sum escapes a name holding a backslash, a line feed or a
  # carriage return (a leading `\` on its line) while busybox does not, and a tab or another control
  # character is not a name any tool in the chain treats alike, so such a name would give a manifest
  # that differs by image or fails the drift check, with the run still exiting 0. Refusing (instead of
  # vendoring the name) keeps the outcome loud and the same on every image. The control set is listed
  # byte by byte (C0 0x01-0x1F and DEL), not as [:cntrl:] or a range, so it does not depend on the
  # locale (a UTF-8 [:cntrl:] also holds U+0080-U+009F, which are ordinary letters' neighbours).
  # NUL-delimited so a line feed inside a name is seen as part of the name.
  UNREPRESENTABLE_CTRL=$'\001\002\003\004\005\006\007\010\011\012\013\014\015\016\017\020\021\022\023\024\025\026\027\030\031\032\033\034\035\036\037\177'
  while IFS= read -r -d '' LAYER_FILE; do
    case "$LAYER_FILE" in
      *\\*|*["$UNREPRESENTABLE_CTRL"]*)
        echo "ERROR: layer file name not representable in the sha256sum manifest (it holds a backslash or a control character): $(printf '%q' "$LAYER_FILE") at tag $TAG in layer '$LAYER' — nothing has been written" >&2
        exit 1
        ;;
    esac
  done < <(git -C "$SOURCE_REPO" ls-tree -r -z --name-only "$TAG" -- "$LAYER")
done

# A mod of the tooling layer takes a whole folder under .claude/skills/ (VEN-ROW-1). A folder of that name
# the previous sync did not write is the consumer's own, and is refused here rather than overwritten
# (VEN-ROW-5). The mod names come from the tag, so no name is spelled here.
preflight_mod_folders() {
  local mod_dirs mod_dir mod_rel
  mod_dirs="$(git -C "$SOURCE_REPO" ls-tree -d --name-only "$TAG" -- tooling/mods/)"
  while IFS= read -r mod_dir; do
    [ -n "$mod_dir" ] || continue
    mod_rel=".claude/skills/${mod_dir#tooling/mods/}"
    # -e follows a symlink, so a dangling one needs -L: mkdir would fail on it halfway through the copy.
    [ -e "$TARGET/$mod_rel" ] || [ -L "$TARGET/$mod_rel" ] || continue
    if [ -f "$MANIFEST_ABS" ] \
       && awk -v p="$mod_rel/" '!/^#/ && index($2, p) == 1 { found = 1 } END { exit !found }' "$MANIFEST_ABS"; then
      continue
    fi
    echo "ERROR: $TARGET/$mod_rel already exists and the previous sync did not vendor it; agent-core ships a mod of that name" >&2
    echo "       and will not overwrite yours. Rename your folder, then re-run. Nothing has been written to $TARGET." >&2
    exit 1
  done <<< "$mod_dirs"
}
preflight_mod_folders

# ---------------------------------------------------------------------------
# Preflight, part 3 — CI job fragments a selected layer ships.
#
# Convention: a layer ships CI jobs as top-level files directly under its own
# `<layer>/ci/` directory — `<layer>/ci/*.yml`. No layer name is hardcoded
# below: this walks $LAYER_ARR exactly like the copy loop further down, so
# `core`, `tooling` and every `stack/<name>` layer are eligible alike, and a
# layer with no `ci/` directory (or an empty one) contributes nothing.
#
# Two things are validated here, entirely before the first byte is written
# into $TARGET (mkdir "$TARGET/.claude" below is that first write) — same
# "nothing has been written" discipline as every preflight above, and
# possible only now that $TAG and $LAYER_ARR are both known-good:
#   1. every top-level job a fragment defines is namespaced
#      `<layer-basename>-` (the layer's own last path component, e.g. `java`
#      for `stack/java`), and no two fragments (in the same layer or across
#      layers) define the same job name. A dot-prefixed hidden/template job
#      (`.foo:`) and GitLab's own fixed global keywords (`variables:`,
#      `default:`, `workflow:`, `include:`, `stages:`) are exempt from the
#      namespace requirement itself — neither is a job GitLab ever runs, so
#      neither can collide with a real job downstream — but they are NOT
#      exempt from the duplicate check: two fragments defining the same
#      hidden job name is a genuine name clash (whichever a downstream
#      `extends:` resolves to is undefined), and two fragments each shipping
#      their own `variables:` (or any of the other four) block is something
#      this splice — a verbatim concatenation, not a YAML-mapping merge —
#      cannot actually serve: a second top-level key of the same name does
#      not merge with the first once parsed, it silently replaces it. Both
#      cases are therefore still tracked in CI_FRAGMENT_JOBS_ALL below and
#      still hard-stop on a second occurrence, just never on the namespace
#      shape;
#   2. none of those top-level keys — real job, hidden job or global
#      keyword alike — collides with one a consumer already defines outside
#      the managed block — the same hard stop preflight_tooling() above
#      already applies to the two fixed job names, extended here to cover
#      every fragment top-level key too.
#
# Populates CI_FRAGMENT_LAYERS[] / CI_FRAGMENT_PATHS[] (parallel arrays, one
# entry per fragment, already in final emission order: layer order, then file
# name) for wire_gitlab_ci() to splice later — so the pinned tag's fragment
# tree is walked exactly once.
# ---------------------------------------------------------------------------
CI_FRAGMENT_LAYERS=()
CI_FRAGMENT_PATHS=()

discover_ci_fragments() {
  local layer frag_list frag_path rest
  for layer in "${LAYER_ARR[@]}"; do
    [ -n "$layer" ] || continue
    # -r (recursive) + sort so a nested subdirectory of ci/ is seen (and
    # skipped below, never silently picked up) rather than missed outright by
    # a non-recursive listing; sort makes file-name order deterministic
    # regardless of git's own tree-entry order.
    frag_list="$(git -C "$SOURCE_REPO" ls-tree -r --name-only "$TAG" -- "$layer/ci" 2>/dev/null | sort)"
    [ -n "$frag_list" ] || continue
    while IFS= read -r frag_path; do
      [ -n "$frag_path" ] || continue
      case "$frag_path" in
        "$layer"/ci/*.yml) ;;
        *) continue ;; # not a *.yml file directly under <layer>/ci/ — ignored, not an error
      esac
      rest="${frag_path#"$layer"/ci/}"
      case "$rest" in
        */*) continue ;; # nested subdirectory of ci/ — not a "top-level file", ignored
      esac
      CI_FRAGMENT_LAYERS+=("$layer")
      CI_FRAGMENT_PATHS+=("$frag_path")
    done <<< "$frag_list"
  done
}
discover_ci_fragments

# ---------------------------------------------------------------------------
# Project-owned CI hooks (Task #120): a fragment's own job may `extends:` a
# hook meant to be filled in BY THE CONSUMER, outside the managed block — the
# channel a fragment has for anything a job-level `variables:` string cannot
# express (a `services:` entry, extra `rules:`, `tags:`, ...). The naming
# convention this pins, once and for all, as part of the layer contract:
# such a hook is named `.<job>-project` for the fragment's own job `<job>`.
# Nothing about WHICH job or WHICH layer is ever hardcoded below — only the
# dot-prefixed "-project" SUFFIX shape is recognized, read back out of
# whatever the fragment's own `extends:` line(s) actually name, so any future
# layer's fragment gets the same treatment for free the moment it starts
# extending a hook shaped this way (`core`, `tooling` and stack/java alike —
# stack/java itself does not use this yet; that is #121). Populates
# CI_PROJECT_HOOKS (deduplicated, first-seen order — layer order, then file
# name, same order CI_FRAGMENT_PATHS was populated in) for
# seed_ci_project_hooks() to seed later, inside wire_gitlab_ci().
# ---------------------------------------------------------------------------
CI_PROJECT_HOOKS=()

discover_ci_fragment_hooks() {
  local i path frag_tmp target

  for i in "${!CI_FRAGMENT_PATHS[@]}"; do
    path="${CI_FRAGMENT_PATHS[$i]}"
    frag_tmp="$(mktemp)"
    git -C "$SOURCE_REPO" show "$TAG:$path" > "$frag_tmp"

    # Same flat-YAML awk idiom detect_ci_stage() already uses elsewhere in
    # this script: an `extends:` value can be a bare scalar on the same line
    # (`extends: .foo`), a bracketed inline list (`extends: [.foo, .bar]`),
    # or a block list (`extends:` alone, followed by indented `- .foo`
    # items) — the three shapes GitLab's own `extends:` keyword accepts, and
    # this reads all three without a yq/python dependency anywhere.
    while IFS= read -r target; do
      [ -n "$target" ] || continue
      case "$target" in
        .*-project)
          case " ${CI_PROJECT_HOOKS[*]} " in
            *" $target "*) ;; # already recorded — dedup, first-seen order kept
            *) CI_PROJECT_HOOKS+=("$target") ;;
          esac
          ;;
        *) ;; # an extends: target of any other shape is not a project-owned
               # hook by this convention (e.g. a fragment extending a hidden
               # job it defines itself) — ignored, not an error.
      esac
    done < <(awk '
      { sub(/\r$/, "") }
      /^[[:space:]]*extends:[[:space:]]*\[/ {
        line = $0
        sub(/^[[:space:]]*extends:[[:space:]]*\[/, "", line)
        sub(/\].*$/, "", line)
        n = split(line, a, ",")
        for (i = 1; i <= n; i++) { gsub(/[ \t"\047]/, "", a[i]); if (a[i] != "") print a[i] }
        next
      }
      /^[[:space:]]*extends:[[:space:]]*$/ { inb = 1; next }
      inb && /^[[:space:]]*#/ { next }
      inb && /^[[:space:]]*-/ {
        s = $0
        sub(/^[[:space:]]*-[[:space:]]*/, "", s)
        sub(/[[:space:]]*#.*$/, "", s)
        gsub(/["\047]/, "", s)
        if (s != "") print s
        next
      }
      inb && /^[^[:space:]]/ { inb = 0 }
      /^[[:space:]]*extends:[[:space:]]*[^[:space:]#]/ {
        line = $0
        sub(/^[[:space:]]*extends:[[:space:]]*/, "", line)
        sub(/[[:space:]]*#.*$/, "", line)
        gsub(/["\047]/, "", line)
        if (line != "") print line
      }
    ' "$frag_tmp")
    rm -f "$frag_tmp"
  done
}
discover_ci_fragment_hooks

# Every top-level key every fragment defines, in discovery order — real job
# names, dot-prefixed hidden job names and GitLab's own global keywords
# (`variables`/`default`/`workflow`/`include`/`stages`) alike; the three
# classes differ only in whether the namespace check applies to them (see
# validate_ci_fragment_jobs() below), never in whether they must be unique.
# Used below for the cross-fragment duplicate check and then, together with
# the two fixed managed job names, for the consumer-collision check.
CI_FRAGMENT_JOBS_ALL=()

validate_ci_fragment_jobs() {
  local i layer path base frag_tmp job

  for i in "${!CI_FRAGMENT_PATHS[@]}"; do
    layer="${CI_FRAGMENT_LAYERS[$i]}"
    path="${CI_FRAGMENT_PATHS[$i]}"
    base="${layer##*/}"

    frag_tmp="$(mktemp)"
    git -C "$SOURCE_REPO" show "$TAG:$path" > "$frag_tmp"

    # Top-level YAML mapping keys: unindented, not a comment, `key:` at the
    # start of the line. Same awk/grep-based flat-YAML idiom detect_ci_stage()
    # already uses below — no yq/python anywhere in this script.
    while IFS= read -r job; do
      [ -n "$job" ] || continue
      case "$job" in
        .*)
          # Hidden/template job (`.foo:`): GitLab never runs a dot-prefixed
          # key as a job — it exists only to be pulled in via `extends:` (or
          # as a YAML anchor) — so it is exempt from the `<base>-` namespace
          # requirement outright: a leading dot can never satisfy "starts
          # with <base>-", so there would be no way to spell a compliant
          # hidden job otherwise.
          #
          # It is NOT exempt from the collision check below, though: two
          # fragments (in the same layer or across layers) defining the same
          # hidden job name IS a genuine clash — whichever `extends:` picks
          # up downstream is whatever the final spliced YAML mapping happens
          # to resolve to, silently. So it still falls through to
          # CI_FRAGMENT_JOBS_ALL+=() below, same as a real job name.
          ;;
        variables|default|workflow|include|stages)
          # GitLab's fixed top-level (non-job) keywords: legitimate content
          # once a fragment needs a shared `variables:`/`default:` block
          # etc., not a job to namespace — exempt from the namespace
          # requirement for the same reason as above.
          #
          # Unlike a hidden job, two fragments each wanting their own
          # `variables:` (or any of the other four) is not itself a
          # "clash" of intent — it is a legitimate thing to want. But this
          # splice mechanism is a verbatim concatenation, never a
          # YAML-mapping merge (deliberately — see the module's own
          # facts VEN-BOOT-14 and VEN-SEAM-9), so it cannot actually serve two fragments
          # defining the same one of these keys: the second occurrence would
          # not merge into the first once parsed, it would silently replace
          # it. A case this mechanism cannot serve must fail loudly rather
          # than pick a silent winner, so it is treated exactly like the
          # hidden-job case below: still falls through to
          # CI_FRAGMENT_JOBS_ALL+=(), still hard-stops on a second
          # occurrence — just never on the namespace shape.
          ;;
        "$base"-*) ;;
        *)
          rm -f "$frag_tmp"
          echo "ERROR: $path (layer '$layer') defines job '$job', which is not namespaced" >&2
          echo "       '$base-*' — every top-level job in a layer's CI fragment must start" >&2
          echo "       with '$base-' (its layer's own basename); nothing has been written to $TARGET" >&2
          exit 1
          ;;
      esac
      CI_FRAGMENT_JOBS_ALL+=("$job")
    done < <(grep -E '^[A-Za-z0-9_.-]+:' "$frag_tmp" | sed -E 's/:.*$//')
    rm -f "$frag_tmp"
  done

  if [ "${#CI_FRAGMENT_JOBS_ALL[@]}" -gt 1 ]; then
    local dup_jobs
    dup_jobs="$(printf '%s\n' "${CI_FRAGMENT_JOBS_ALL[@]}" | sort | uniq -d)"
    if [ -n "$dup_jobs" ]; then
      # Covers all three classes alike (real job, dot-prefixed hidden job,
      # GitLab global keyword): whichever it is, the spliced YAML would end
      # up with the same top-level key twice, and a mapping parser keeps only
      # the last occurrence — silently dropping the first. Refuse instead of
      # guessing which one "wins".
      echo "ERROR: top-level key(s) defined by more than one layer CI fragment: $(printf '%s' "$dup_jobs" | tr '\n' ' ')— this would splice into a .gitlab-ci.yml with a duplicate top-level key (a job/hidden-job name clash, or a GitLab global keyword no fragment can safely share) — nothing has been written to $TARGET" >&2
      exit 1
    fi
  fi
}
validate_ci_fragment_jobs

# A narrower, purely fragment-internal collision that preflight_ci_fragment_collisions()
# below cannot see (it only ever reads the CONSUMER's own .gitlab-ci.yml, never a
# fragment's content): a project-owned hook (CI_PROJECT_HOOKS[], discovered above
# from some fragment's own `extends:` line) that some fragment — the very one that
# extends: it, or a different one entirely — ALSO defines as its own top-level key
# (now sitting in CI_FRAGMENT_JOBS_ALL[], just populated by validate_ci_fragment_jobs()
# above). That combination is never caught by anything already in this script:
# CI_PROJECT_HOOKS[] only ever holds an `extends:` VALUE, never a key any fragment
# DEFINES, and validate_ci_fragment_jobs()'s own dup-key check only compares
# CI_FRAGMENT_JOBS_ALL against itself, never against CI_PROJECT_HOOKS. Left
# unchecked it still produces a real duplicate top-level key once wired, exactly
# the failure mode preflight_ci_fragment_collisions() exists to refuse on: the
# project-owned stub seed_ci_project_hooks() would write OUTSIDE the managed
# block, and the fragment's own definition of that same key spliced verbatim
# INSIDE it. Checked here — once both arrays are populated — rather than folded
# into discover_ci_fragment_hooks() (which runs before CI_FRAGMENT_JOBS_ALL exists
# at all) or into validate_ci_fragment_jobs() itself (whose dup-key check is
# fragment-vs-fragment, a different comparison). Same refuse-rather-than-guess
# posture as preflight_ci_fragment_collisions() below, just for a
# fragment-vs-fragment clash instead of a fragment-vs-consumer one.
preflight_ci_fragment_hook_collisions() {
  local hook

  [ "${#CI_PROJECT_HOOKS[@]}" -gt 0 ] || return 0
  [ "${#CI_FRAGMENT_JOBS_ALL[@]}" -gt 0 ] || return 0

  for hook in "${CI_PROJECT_HOOKS[@]}"; do
    case " ${CI_FRAGMENT_JOBS_ALL[*]} " in
      *" $hook "*)
        echo "ERROR: '$hook' is extended (as a project-owned '.<job>-project' hook) by a" >&2
        echo "       layer CI fragment, but ALSO defined as a top-level key by a layer CI" >&2
        echo "       fragment (the same one or a different one). This sync refuses to guess" >&2
        echo "       whether the seeded consumer stub or the fragment's own definition should" >&2
        echo "       win once both land in $TARGET/.gitlab-ci.yml — one outside the managed" >&2
        echo "       block, one spliced inside it — so nothing has been written to $TARGET." >&2
        echo "       Rename the hook, or stop the fragment from defining it itself, and re-run." >&2
        exit 1
        ;;
    esac
  done
}
preflight_ci_fragment_hook_collisions

# Same hard stop preflight_tooling() already applies to the two fixed managed
# job names (instructions-drift, sync-instructions), extended to every
# fragment top-level key just validated above (real job, hidden job or global
# keyword alike — CI_FRAGMENT_JOBS_ALL carries all three) — checked here,
# once fragment discovery is done, rather than inside preflight_tooling()
# itself, since that function runs before $TAG/$LAYER_ARR are resolved.
preflight_ci_fragment_collisions() {
  local ci_abs="$TARGET/.gitlab-ci.yml" remainder job

  [ "${#CI_FRAGMENT_JOBS_ALL[@]}" -gt 0 ] || return 0
  [ -f "$ci_abs" ] || return 0

  remainder="$(mktemp)"
  ci_strip_managed_block "$ci_abs" "$remainder"
  for job in "${CI_FRAGMENT_JOBS_ALL[@]}"; do
    if grep -qE "^${job}:" < <(tr -d '\r' < "$remainder"); then
      rm -f "$remainder"
      echo "ERROR: $ci_abs already defines its own top-level '$job' key outside the" >&2
      echo "       agent-core managed block. GitLab would silently keep only one of the two" >&2
      echo "       definitions, so this sync refuses to guess and has written nothing." >&2
      echo "       Remove (or rename) the consumer's own '$job' — the managed block replaces it" >&2
      echo "       with a vendored layer CI fragment — and re-run." >&2
      exit 1
    fi
  done
  rm -f "$remainder"
}
preflight_ci_fragment_collisions

# ---------------------------------------------------------------------------
# Preflight, part 3b — the CI stage the managed block and the spliced fragments
# share. A job that names a stage the file does not declare makes GitLab create
# no pipeline at all, so the rule is decided here, before the first byte is
# written, and wire_gitlab_ci() applies the same decision:
#   * the consumer's own content (outside the block, minus the seeded project
#     hooks) has no `stages:` key -> the block uses `verify` and declares
#     `stages:` itself: only `verify` when that content is just comments, else
#     GitLab's defaults plus `verify` (jobs without a `stage:` stay valid);
#   * the consumer has a `stages:` key -> detect_ci_stage() picks the block's
#     stage, the key is never edited, and a stage a fragment uses that the list
#     lacks refuses the run with nothing written.
# Only the consumer's own content decides, never the fragments (they sit inside
# the block), so a repeated run writes the same file.
# ---------------------------------------------------------------------------

# Every stage the consumer's `stages:` key declares, one per line (empty when
# the key is absent or has no entries). $1 = a file with the managed block and
# the seeded hooks already removed.
ci_declared_stages() {
  awk '
    # Strip a trailing CR first (a CRLF-stored consumer file read on a Linux
    # runner), so stage names never come back as "build\r".
    { sub(/\r$/, "") }
    /^stages:[[:space:]]*\[/ {
      line = $0
      sub(/^stages:[[:space:]]*\[/, "", line)
      sub(/\].*$/, "", line)
      n = split(line, a, ",")
      for (i = 1; i <= n; i++) { gsub(/[ \t"\047]/, "", a[i]); if (a[i] != "") print a[i] }
      exit
    }
    /^stages:[[:space:]]*$/ { inb = 1; next }
    inb && /^[[:space:]]*#/ { next }
    inb && /^[[:space:]]*-/ {
      s = $0
      sub(/^[[:space:]]*-[[:space:]]*/, "", s)
      sub(/#.*$/, "", s)
      gsub(/[ \t"\047]/, "", s)
      if (s != "") print s
      next
    }
    inb && /^[^[:space:]]/ { inb = 0 }
  ' "$1"
}

# Pick the stage the managed jobs run in when the consumer declares `stages:`:
#   * a list that contains `verify`  -> verify;
#   * else a list that contains `test` -> test;
#   * else                           -> the list's first stage;
#   * no entries found               -> `verify` (the caller only asks when the
#     key exists; the stage-plan refusal then names whatever is missing).
# Deterministic: the same input file always yields the same block, which is
# what makes the re-run a no-op.
detect_ci_stage() {
  local stages
  stages="$(ci_declared_stages "$1")"

  if [ -z "$stages" ]; then
    echo "verify"
  elif grep -qx 'verify' <<<"$stages"; then
    echo "verify"
  elif grep -qx 'test' <<<"$stages"; then
    echo "test"
  else
    head -n1 <<<"$stages"
  fi
}

# A copy of $1 with every top-level block belonging to a project-owned hook
# (CI_PROJECT_HOOKS — whether still the bare stub seed_ci_project_hooks()
# itself wrote, or since hand-filled by the consumer) removed: the key line
# and every more-indented line beneath it, up to the next line that starts
# at column 0. Written to $2. A hook is never a runnable job — GitLab only
# ever reaches it via `extends:` — so its mere presence must never count as
# "the consumer has real content of their own" for the stage-detection check
# below (emit_stages/stage): without this filter, the SECOND bootstrap run
# against the same target would see the FIRST run's own seeded stub sitting
# in $remainder and flip the managed block's stage from "verify" (nothing of
# the consumer's own yet) to the four-stage default list — a
# self-inflicted, non-idempotent side effect of seeding, not a genuine
# change in what the consumer wrote. Filtering out exactly the hook
# blocks (never anything else) keeps that decision identical whether this is
# the first run (no hook written yet) or the Nth (hook already there).
ci_content_without_project_hooks() {
  local src="$1" dest="$2" hook work
  work="$(mktemp)"
  cp "$src" "$work"

  for hook in "${CI_PROJECT_HOOKS[@]}"; do
    [ -n "$hook" ] || continue
    awk -v key="${hook}:" '
      { line = $0; sub(/\r$/, "", line) }
      {
        if (substr(line, 1, length(key)) == key) { skip = 1; next }
        if (skip && (line ~ /^[[:space:]]/)) { next }
        skip = 0
        print
      }
    ' "$work" > "$work.next"
    mv "$work.next" "$work"
  done

  mv "$work" "$dest"
}

# Decide the stage plan from the consumer's own content ($1 = the file with the
# managed block stripped). Sets CI_STAGE_PLAN to one of
#   none     the consumer declares `stages:`; the block adds nothing
#   verify   nothing of the consumer's own: the block declares `stages: verify`
#   default  own jobs but no `stages:`: the block declares build/test/verify/deploy
#   include  a top-level `include:` and no `stages:`: the included file may declare the
#            list, and a `stages:` here would REPLACE it (GitLab does not merge arrays),
#            so none is written and the jobs run in `test`
# and CI_STAGE to the stage the block's two jobs run in.
CI_STAGE_PLAN=""
CI_STAGE=""
plan_ci_stages() {
  local probe
  probe="$(mktemp)"
  ci_content_without_project_hooks "$1" "$probe"
  if grep -qE '^stages:' < <(tr -d '\r' < "$probe"); then
    CI_STAGE_PLAN="none"
    CI_STAGE="$(detect_ci_stage "$probe")"
  elif grep -qE '^include:' < <(tr -d '\r' < "$probe"); then
    CI_STAGE_PLAN="include"
    CI_STAGE="test"
  elif grep -qE '^[[:space:]]*[^[:space:]#]' "$probe"; then
    CI_STAGE_PLAN="default"
    CI_STAGE="verify"
  else
    CI_STAGE_PLAN="verify"
    CI_STAGE="verify"
  fi
  rm -f "$probe"
}

# The stages one spliced fragment uses ($1 = its path at the pinned tag), one per line.
ci_fragment_stages() {
  git -C "$SOURCE_REPO" show "$TAG:$1" | tr -d '\r' \
    | awk '/^[[:space:]]+stage:[[:space:]]*/ { s = $0; sub(/^[[:space:]]+stage:[[:space:]]*/, "", s); sub(/[[:space:]]*#.*$/, "", s); gsub(/["\047[:space:]]/, "", s); if (s != "" && !(s in seen)) { seen[s] = 1; print s } }'
}

# Refuse, before anything is written, a consumer whose own `stages:` list lacks
# a stage a spliced fragment uses.
preflight_ci_stages() {
  local ci_abs="$TARGET/.gitlab-ci.yml" remainder probe declared frag_path stage
  [ "${#CI_FRAGMENT_PATHS[@]}" -gt 0 ] || return 0
  [ -f "$ci_abs" ] || return 0

  remainder="$(mktemp)"
  ci_strip_managed_block "$ci_abs" "$remainder"
  plan_ci_stages "$remainder"
  if [ "$CI_STAGE_PLAN" = "none" ]; then
    probe="$(mktemp)"
    ci_content_without_project_hooks "$remainder" "$probe"
    declared="$(ci_declared_stages "$probe")"
    rm -f "$probe"
    for frag_path in "${CI_FRAGMENT_PATHS[@]}"; do
      while IFS= read -r stage; do
        [ -n "$stage" ] || continue
        # GitLab's own `.pre` and `.post` stages exist in every pipeline and are never listed in a
        # `stages:` block (listing them is not required); only a stage a consumer must declare is checked.
        case "$stage" in .pre|.post) continue ;; esac
        if ! grep -qxF "$stage" <<<"$declared"; then
          rm -f "$remainder"
          echo "ERROR: the layer CI fragment $frag_path uses stage '$stage', which the 'stages:' list in" >&2
          echo "       $ci_abs does not declare — GitLab would create no pipeline at all." >&2
          echo "       Add '$stage' to that 'stages:' list and re-run; this sync has written nothing." >&2
          exit 1
        fi
      done < <(ci_fragment_stages "$frag_path")
    done
  fi
  rm -f "$remainder"
}
preflight_ci_stages

# ---------------------------------------------------------------------------
# Preflight, part 4 — the roles a selected layer ships (a stack layer's
# `layer.json` manifest, `roles` key). Validated here, before the first byte
# is written, like every part above: a malformed manifest, a declared file
# that is missing at the tag, or a role name already taken (by a core role,
# another entry, or another selected layer) stops the run with the target
# untouched.
#
# Populates ROLE_PLAN (a temp file) with one line per file to install:
#   file<TAB><source path in the repo><TAB><destination under the target>
# The copy loop below redirects the `file` sources to the destinations a core
# role's files land at (VEN-ROLE-7). The same run verifies that the layer's own
# agent file carries the role's frontmatter hook entry (VEN-ROLE-20); the hook
# is never wired into settings.json (VEN-ROLE-8). The module reading the manifests is itself vendored from
# the tag, so the validation rules live in exactly one place. It is loaded only
# when some selected layer actually ships a manifest: a layer set without one
# is untouched by any of this (VEN-ROLE-16), including a tag that predates the
# module.
# ---------------------------------------------------------------------------
ROLE_PLAN="$(mktemp)"
ROLE_PREV_HOOKS="$(mktemp)"
ROLE_PREV_ROLES="$(mktemp)"
trap 'rm -f "$ROLE_PLAN" "$ROLE_PREV_HOOKS" "$ROLE_PREV_ROLES"' EXIT
layer_role_preflight() {
  local layer manifests="" lr_js
  # The hook entries the PREVIOUS sync wired, read from the manifests still vendored in the target
  # (they are overwritten below), by the module that sync vendored: a layer deselected on this run
  # has its entry removed from settings.json (VEN-ROLE-10), even when no selected layer ships a manifest.
  if [ -f "$TARGET/.claude/tooling/layer-roles.cjs" ]; then
    node "$TARGET/.claude/tooling/layer-roles.cjs" installed-hooks --target "$TARGET" > "$ROLE_PREV_HOOKS" || : > "$ROLE_PREV_HOOKS"
    # Likewise the role NAMES: the MCP server entry and pre-approval name of a role whose layer is deselected
    # on this run are removed (MCP-LROLE-9); an older module without the subcommand yields an empty list.
    node "$TARGET/.claude/tooling/layer-roles.cjs" installed-roles --target "$TARGET" > "$ROLE_PREV_ROLES" 2>/dev/null || : > "$ROLE_PREV_ROLES"
  fi
  for layer in "${LAYER_ARR[@]}"; do
    case "$layer" in
      stack/*) ;;
      *) continue ;;
    esac
    # Captured first, never piped to grep -q (the SIGPIPE-under-pipefail race documented above).
    manifests="$manifests$(git -C "$SOURCE_REPO" ls-tree --name-only "$TAG" -- "$layer/layer.json")"
  done
  [ -n "$manifests" ] || return 0
  lr_js="$(mktemp)"
  if ! git -C "$SOURCE_REPO" show "$TAG:tooling/layer-roles.cjs" > "$lr_js" 2>/dev/null; then
    rm -f "$lr_js"
    echo "ERROR: a selected layer ships a layer.json manifest but tooling/layer-roles.cjs is missing at tag $TAG — nothing has been written" >&2
    exit 1
  fi
  if ! node "$lr_js" preflight --source "$SOURCE_REPO" --tag "$TAG" --layers "$LAYERS" > "$ROLE_PLAN"; then
    rm -f "$lr_js"
    echo "       Nothing has been written to $TARGET." >&2
    exit 1
  fi
  rm -f "$lr_js"
}
layer_role_preflight

# Deliberately NOT `git -C "$SOURCE_REPO" remote get-url origin`: an `origin`
# remote can carry embedded credentials or a rewritten in-network host alias,
# and that must never reach a file a consumer commits. The manifest must
# record the canonical clean URL unless the caller explicitly overrides it
# with --source-url.
CANONICAL_SOURCE_URL="https://gitlab.com/kekrop-lab/agent-core/instructions.git"
SOURCE_URL="${SOURCE_URL_ARG:-$CANONICAL_SOURCE_URL}"

# Defense in depth: strip any `user[:pass]@` userinfo from whatever ended up
# in $SOURCE_URL — the default is already clean, but an explicit
# --source-url override should never be trusted blindly either.
SOURCE_URL="$(printf '%s' "$SOURCE_URL" | sed -E 's#^([a-zA-Z][a-zA-Z0-9+.-]*://)[^/@]*@#\1#')"
if grep -qE '^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]*@' <<<"$SOURCE_URL"; then
  echo "ERROR: refusing to write a source URL that still carries userinfo after sanitization: $SOURCE_URL" >&2
  exit 1
fi

mkdir -p "$TARGET/.claude"

HEADER_TEXT="VENDORED from agent-core@$TAG — do not edit here; open a task in agent-core"

# The header must be a COMMENT in the target file's own language: an HTML
# comment pasted on top of a shell script or a .cjs hook would be a syntax
# error the moment CI or a Claude Code hook executes it. `.txt` hook payloads
# are the one exception: they carry no comment syntax that stays invisible
# when read verbatim into a live session's stdout (see the header comment at
# the top of this script), so header_for() deliberately returns an EMPTY
# string for them rather than inventing one — the caller below skips stamping
# entirely on an empty result. `.json` is the same EMPTY-string case for the
# same reason, since Task #621: JSON has no comment syntax at all, so the
# four `.json` files this repo ships (`.claude/mcp-gitlab-config.json` among
# them) used to fall through to the HTML-comment default below and land in
# every consumer as invalid JSON (Issue #619). `.yml`/`.yaml` gets its own
# case for the same reason as `.sh`: YAML has no `<!-- -->` comment syntax,
# so a vendored CI job fragment (`<layer>/ci/*.yml`, spliced into the
# consumer's `.gitlab-ci.yml` verbatim by wire_gitlab_ci() below) must never
# be stamped with the default HTML-comment header — that would land as
# invalid YAML the instant it is vendored, whether or not it is ever
# spliced. `.conf` gets the same `# ` syntax as `.sh`/`.yml` for the same
# reason again: an nginx config file has no `<!-- -->` comment syntax
# either, and stamping one would make the daemon refuse to start on
# "unknown directive" the moment the file is actually used, not merely fail
# to parse as some other format (the case was added for
# reports-host/nginx.conf, Task #137; that file is gone since Task #140,
# but the rule stays — it is generic and applies to any `.conf` this script
# vendors, not to one file in particular). `.md` gets its own explicit case,
# since Task #621, emitting exactly the same `<!-- %s -->` form the default
# used to guess — Markdown genuinely does understand an HTML comment, so the
# stamped text is correct for it, but it is now named on purpose rather than
# reached by falling through an unchecked default. Add a case here, never
# let a new extension fall through to the default without checking first
# whether that target format understands `<!-- -->` at all — the default
# below no longer guesses on a new extension's behalf (Task #621): it prints
# NO header and warns on stderr instead, precisely because guessing HTML-
# comment syntax for `.json` is what produced this bug in the first place.
header_for() {
  case "$1" in
    *.sh|*.bash) printf '# %s' "$HEADER_TEXT" ;;
    *.yml|*.yaml) printf '# %s' "$HEADER_TEXT" ;;
    *.conf) printf '# %s' "$HEADER_TEXT" ;;
    # .worktreeinclude (core/templates/.worktreeinclude, seeded to a
    # consumer's own root <target>/.worktreeinclude by seed_project_file()
    # below, Task #400) has no `<!-- -->` comment syntax either — a
    # worktree-copy reader that only skips `#`-prefixed/blank lines would
    # treat an HTML-comment header line as a literal path entry to copy,
    # not as a comment. `# ` matches this file's own convention (see its own
    # body).
    *.worktreeinclude) printf '# %s' "$HEADER_TEXT" ;;
    # `.ts` (stack/ui-web/templates/storybook-preview.ts, Task #931) takes the same `//` line comment.
    *.js|*.cjs|*.mjs|*.ts) printf '// %s' "$HEADER_TEXT" ;;
    # `.java` (stack/java/tooling/AgentLayerCheck.java, agent-core Task #657)
    # uses the same `//` line-comment syntax as `.js`/`.cjs` above — a
    # leading `//` line is ordinary, valid Java regardless of what follows
    # it (a `/*` block comment, a class declaration), and does not disturb
    # JEP 330 single-file source-launch (`java <file>.java`), which only
    # special-cases a literal `#!` on line 1, never a `//` comment.
    *.java) printf '// %s' "$HEADER_TEXT" ;;
    # A Dockerfile has no extension, so it is cased by its file name. A `#` line is an ordinary comment in
    # it, and the vendored copy is still built from its own directory, so the header changes nothing the
    # builder reads (a `# syntax=` parser directive would have to stay first; no shipped Dockerfile has one).
    Dockerfile|*/Dockerfile) printf '# %s' "$HEADER_TEXT" ;;
    *.txt) printf '' ;;
    # JSON has no comment syntax at all — an empty header here is the same
    # "deliver byte-for-byte, no stamping" contract `.txt` already uses, not
    # a new mechanism (Task #621; Issue #619's alternative, a top-level
    # "$comment"/"$vendored" JSON member, was considered and rejected: it
    # needs a JSON-aware writer on every vendoring run, when this script's
    # own dependency contract is stock POSIX tooling with no parser in it).
    *.json) printf '' ;;
    # Markdown is the one format the HTML-comment form was actually written
    # for — named explicitly now rather than reached through the default
    # (Task #621), so a future unhandled extension can never silently share
    # this case's correctness by accident of falling through the same path.
    *.md) printf '<!-- %s -->' "$HEADER_TEXT" ;;
    # `.xml` (stack/java/agent-layer-assembly.xml, agent-core Task #657)
    # DOES understand the `<!-- -->` form, unlike `.json` above — but ONLY
    # once the header lands as the very first thing in the file, before any
    # root element. An XML declaration (`<?xml version="1.0" ...?>`), if
    # present, MUST be the document's own first characters — the stamping
    # loop below always writes $HEADER on the file's own first line for a
    # file with no shebang/frontmatter (the case every `.xml` file here
    # falls into), so a comment stamped ahead of an existing `<?xml ...?>`
    # declaration would push that declaration to line 2 and make the
    # vendored copy invalid XML. The vendored `.xml` file(s) under
    # stack/java/ are therefore written with NO XML declaration at all
    # (legal XML — a parser defaults to version 1.0/UTF-8 when it is
    # absent), so a leading comment is the document's first Misc production
    # and stays perfectly valid. Never add an XML declaration back to a
    # vendored `.xml` source file without also moving this stamping past it.
    *.xml) printf '<!-- %s -->' "$HEADER_TEXT" ;;
    *)
      echo "warning: no header_for() case for $1 — vendored without a VENDORED header; add a case in agent-core" >&2
      printf ''
      ;;
  esac
}

# Raw blob extractor for the vendoring loop below. The pinned tag's blobs are streamed out of the git
# object store by ONE `git cat-file --batch` per layer and split into one scratch file per object by
# this node script. node is already an unconditional prerequisite (see "Requires" at the top), so the
# batch path adds no new tool. Not `git archive | tar`: tar is not a declared prerequisite, and
# archive applies the tag's .gitattributes and the reader's core.autocrlf, so its bytes could differ
# from the blob. Not one `git show` per file either: a process start per file is what this removes.
# `cat-file --batch` prints `<sha> blob <size>\n<size bytes>\n` per object, in the order asked.
RAW_DIR="$(mktemp -d)"
SPLIT_JS="$(mktemp)"
cat > "$SPLIT_JS" <<'SPLIT_NODE_EOF'
'use strict';
const fs = require('fs');
const path = require('path');
const [outDir, countArg] = process.argv.slice(2);
const expected = Number(countArg);
const fail = (msg) => { console.error('ERROR: blob extraction failed: ' + msg); process.exit(1); };
const chunks = [];
process.stdin.on('data', (chunk) => chunks.push(chunk));
process.stdin.on('end', () => {
  const buf = Buffer.concat(chunks);
  let pos = 0;
  let n = 0;
  while (pos < buf.length) {
    const eol = buf.indexOf(0x0a, pos);
    if (eol < 0) fail('truncated object header at byte ' + pos);
    const [sha, type, size] = buf.toString('latin1', pos, eol).split(' ');
    // `<sha> missing` (two fields) or a non-blob entry such as a submodule: never silently skipped.
    if (type !== 'blob') fail('object ' + sha + ' is not a readable blob (' + (type || 'no type') + ')');
    const len = Number(size);
    const start = eol + 1;
    if (!Number.isInteger(len) || len < 0 || start + len >= buf.length || buf[start + len] !== 0x0a) {
      fail('truncated content of object ' + sha);
    }
    fs.writeFileSync(path.join(outDir, String(n)), buf.subarray(start, start + len));
    pos = start + len + 1;
    n += 1;
  }
  if (n !== expected) fail('read ' + n + ' objects, expected ' + expected);
});
SPLIT_NODE_EOF

TMP_FILES="$(mktemp)"
trap 'rm -rf "$TMP_FILES" "$TMP_FILES.layer" "$TMP_FILES.shas" "$TMP_FILES.sums" "$TMP_FILES.hashes" "$TMP_FILES.old" "$TMP_FILES.new" "$TMP_FILES.stale" "$TMP_FILES.stylenote" "$ROLE_PLAN" "$ROLE_PREV_HOOKS" "$ROLE_PREV_ROLES" "$RAW_DIR" "$SPLIT_JS"' EXIT

# The file list recorded by the PREVIOUS sync (empty on a first run). After
# vendoring, anything listed here that the new set no longer contains is a file
# THIS script wrote at an older tag and that the layer has since dropped or
# renamed; it is removed below. Without that, a removed file survives on disk,
# vanishes from the manifest, and the very next drift check fails on a file the
# consumer never touched.
if [ -f "$MANIFEST_ABS" ]; then
  awk '!/^#/ && NF >= 2 { print $2 }' "$MANIFEST_ABS" | sort > "$TMP_FILES.old"
else
  : > "$TMP_FILES.old"
fi

# The role plan's `file` redirects (source TAB destination), read once into a newline-delimited
# string the loop below looks up with shell patterns, so a lookup starts no process.
ROLE_FILE_MAP=""
if [ -s "$ROLE_PLAN" ]; then
  ROLE_FILE_MAP="$(awk -F'\t' '$1 == "file" { print $2 "\t" $3 }' "$ROLE_PLAN")"
  ROLE_FILE_MAP=$'\n'"$ROLE_FILE_MAP"$'\n'
fi

for LAYER in "${LAYER_ARR[@]}"; do
  [ -n "$LAYER" ] || continue

  # -z: git C-quotes a path with a non-ASCII byte, a quote, a backslash or a tab unless told otherwise,
  # and the quoted text would be vendored as a literal file name; NUL-delimited records are raw.
  # Every file that exists under $LAYER/ at the pinned tag: mode, type, object
  # id and path. Non-emptiness of every selected layer was already validated by
  # the preflight above, before anything was written.
  git -C "$SOURCE_REPO" ls-tree -r -z "$TAG" -- "$LAYER" > "$TMP_FILES.layer"

  # First pass, shell builtins only: destination mapping, the executable set and
  # the object ids to read. The expensive work then runs ONCE per layer (mkdir,
  # blob read, chmod, git add, sha256sum) instead of once per file.
  LAYER_SRC=()
  LAYER_DEST=()
  LAYER_DIRS=()
  EXEC_REL=()
  while IFS= read -r -d "" LS_LINE; do
    LS_META="${LS_LINE%%$'\t'*}"
    SRC_PATH="${LS_LINE#*$'\t'}"
    # Destination mapping (see the header comment above): the "core/" layer
    # prefix is stripped; tooling/commands/* and tooling/mods/* ALSO drop
    # their layer prefix, landing at .claude/commands/ (which Claude Code
    # requires for slash-command discovery) and .claude/skills/ (where it
    # discovers a project's mods); every other layer (e.g.
    # stack/<name>, the rest of tooling/) keeps its full path under .claude/.
    case "$SRC_PATH" in
      core/*) DEST_REL=".claude/${SRC_PATH#core/}" ;;
      tooling/commands/*) DEST_REL=".claude/commands/${SRC_PATH#tooling/commands/}" ;;
      tooling/mods/*) DEST_REL=".claude/skills/${SRC_PATH#tooling/mods/}" ;;
      *) DEST_REL=".claude/$SRC_PATH" ;;
    esac
    # A selected layer's role files (skill, agent, patterns template) land where a core role's do and
    # nowhere else (VEN-ROLE-7); the plan was validated by the role preflight above. The hook and the
    # manifest keep their layer paths.
    case "$ROLE_FILE_MAP" in
      *$'\n'"$SRC_PATH"$'\t'*)
        ROLE_DEST="${ROLE_FILE_MAP#*$'\n'"$SRC_PATH"$'\t'}"
        ROLE_DEST="${ROLE_DEST%%$'\n'*}"
        [ -z "$ROLE_DEST" ] || DEST_REL="$ROLE_DEST"
        ;;
    esac
    LAYER_SRC+=("$SRC_PATH")
    LAYER_DEST+=("$DEST_REL")
    LAYER_DIRS+=("$TARGET/${DEST_REL%/*}")
    # The executable set comes from the tag's own tree listing, never a hardcoded file list.
    case "$LS_META" in
      "100755 "*) EXEC_REL+=("$DEST_REL") ;;
    esac
    printf '%s\n' "${LS_META##* }"
  done < "$TMP_FILES.layer" > "$TMP_FILES.shas"
  rm -f "$TMP_FILES.layer"
  [ "${#LAYER_SRC[@]}" -gt 0 ] || continue

  mkdir -p "${LAYER_DIRS[@]}"
  for DEST_REL in "${LAYER_DEST[@]}"; do journal pending "$DEST_REL"; done
  # Read from the tag's git objects, never a checkout: safe from any branch, even a dirty one.
  git -C "$SOURCE_REPO" cat-file --batch < "$TMP_FILES.shas" | node "$SPLIT_JS" "$RAW_DIR" "${#LAYER_SRC[@]}"

  for ((IDX = 0; IDX < ${#LAYER_SRC[@]}; IDX++)); do
    SRC_PATH="${LAYER_SRC[IDX]}"
    DEST_REL="${LAYER_DEST[IDX]}"
    DEST_ABS="$TARGET/$DEST_REL"
    RAW_TMP="$RAW_DIR/$IDX"
    HEADER="$(header_for "$SRC_PATH")"

    # The first line, read once with builtins: the stamping branches below only ever
    # inspect it, and FIRST_EOL records whether it ended in a newline (`read` returns
    # non-zero for a final line without one, yet still sets the variable). Skipped for
    # a file that is delivered unstamped.
    FIRST_LINE=""
    FIRST_EOL=0
    if [ -n "$HEADER" ] && IFS= read -r FIRST_LINE < "$RAW_TMP"; then
      FIRST_EOL=1
    fi

    if [ -z "$HEADER" ]; then
      # header_for() returned nothing (currently: .txt hook payloads) —
      # deliver the file byte-for-byte, no stamping of any kind.
      cat "$RAW_TMP" > "$DEST_ABS"
    elif case "$SRC_PATH" in
           # A `.yml`/`.yaml` CI job fragment never carries closing-delimited
           # frontmatter in the SKILL.md/agents/<role>.md sense — it is
           # idiomatic YAML for it to open with a bare, UNCLOSED document-start
           # marker (`---` with no second `---` anywhere below). The frontmatter
           # branch below only terminates on a SECOND '^---$'; fed such a
           # fragment it never finds one, `in_fm` stays 1 through EOF, and the
           # header line is never printed — the file vendors byte-identical to
           # its header-less source. Exclude every `.yml`/`.yaml` fragment from
           # this branch outright (regardless of its first line) so it always
           # falls through to the shebang/else cases below, which prefix the
           # header unconditionally instead of hunting for a closing marker
           # that these files are never guaranteed to have.
           *.yml|*.yaml) false ;;
           *) [ "$FIRST_LINE" = "---" ] ;;
         esac; then
      # Frontmatter file (SKILL.md / agents/<role>.md): the header goes
      # immediately AFTER the closing '---' — frontmatter must stay first or
      # the skill/agent loaders break. Locate the closing '---' with a plain
      # bash read loop, then split with head/tail, rather than awk (#446):
      # `awk` is not guaranteed 8-bit clean — on busybox/mawk (the alpine:3.20
      # image every consumer's own `sync-instructions` CI job runs on) a NUL
      # byte inside a record terminates it early, so a NUL anywhere in the
      # file's body is delivered as a stray line feed instead of being copied
      # byte-for-byte. `grep -n` was tried here first and rejected: GNU grep
      # buffers a read-ahead chunk and, whenever that chunk contains a NUL
      # anywhere in it (not merely on the matched line), silently switches to
      # "Binary file ... matches" instead of printing the line number — even
      # with `-m2` — so it cannot be trusted to find the closing delimiter on
      # a file whose BODY (past the delimiter) later carries a NUL. The read
      # loop below only ever consumes lines up to and including the closing
      # delimiter (it `break`s the instant it finds it), so it never reaches
      # any NUL the body might carry — the loop's plain `$LINE = "---"`
      # string comparison never depends on 8-bit-clean handling either.
      # `head`/`tail` are plain byte-counted copies (they split on '\n' the
      # same way regardless of any NUL elsewhere in the stream) and stay
      # byte-transparent for the actual content copy.
      CLOSE_LINE=0
      FM_MARKER_COUNT=0
      while IFS= read -r FM_LINE || [ -n "$FM_LINE" ]; do
        CLOSE_LINE=$((CLOSE_LINE + 1))
        if [ "$FM_LINE" = "---" ]; then
          FM_MARKER_COUNT=$((FM_MARKER_COUNT + 1))
          [ "$FM_MARKER_COUNT" -eq 2 ] && break
        fi
      done < "$RAW_TMP"
      if [ "$FM_MARKER_COUNT" -lt 2 ]; then
        # No closing '---' found by EOF — matches the old awk's own fallback
        # (`in_fm` stays 1 through EOF, the header line is never printed):
        # deliver the file unstamped rather than appending the header at EOF.
        # Not expected to fire for the files that actually reach this branch
        # (SKILL.md / agents/<role>.md always close their frontmatter) — the
        # one known never-closes case, a `.yml`/`.yaml` CI job fragment, is
        # excluded from this branch entirely by the case check above.
        cat "$RAW_TMP" > "$DEST_ABS"
      else
        # `head -n "$CLOSE_LINE"` is a byte-counted copy — it never ADDS a
        # newline the source didn't have. When the closing '---' is also the
        # file's own LAST byte with no trailing '\n', that copy ends
        # mid-line and the header lands concatenated onto it
        # (`---HEADERLINE`) instead of starting on its own line — a genuine
        # regression against the replaced `awk` construct, whose `print`
        # always terminates every record it emits regardless of the
        # source's own trailing-newline state (#446 review round 1).
        # Materialize the head copy first so its own last byte can be
        # inspected, then newline-terminate it explicitly whenever it does
        # not already end in one. Deliberately does NOT check via a raw
        # `$(tail -c1 "$HEAD_TMP")` capture: bash command substitution
        # silently DROPS embedded/trailing NUL bytes (confirmed empirically
        # — `bash: warning: command substitution: ignored null byte in
        # input`), so a NUL last byte would read back as an EMPTY capture —
        # indistinguishable from the case where the last byte genuinely IS a
        # newline and `$(...)` stripped it — and get silently (and wrongly)
        # treated as already newline-terminated (#446 review round 2). `od`
        # instead renders the byte as plain ASCII hex TEXT, never the raw
        # byte itself, so the value captured into a shell variable here is
        # always an ordinary printable string regardless of which byte tail
        # read; this comparison is sound for every byte value, including
        # 0x00 and 0x0a.
        HEAD_TMP="$(mktemp)"
        head -n "$CLOSE_LINE" "$RAW_TMP" > "$HEAD_TMP"
        {
          cat "$HEAD_TMP"
          [ "$(tail -c1 "$HEAD_TMP" | od -An -tx1 | tr -d ' \n')" = "0a" ] || printf '\n'
          printf '%s\n' "$HEADER"
          tail -n "+$((CLOSE_LINE + 1))" "$RAW_TMP"
        } > "$DEST_ABS"
        rm -f "$HEAD_TMP"
      fi
    elif [[ "$FIRST_LINE" == '#!'* ]]; then
      # Executable (tooling/*.sh, tooling/hooks/*.cjs): the shebang MUST stay
      # on line 1, so the header goes on line 2. Byte-transparent split (#446,
      # same `awk`-is-not-8-bit-clean reasoning as the frontmatter branch
      # above): `head -n1` and `tail -n +2` are plain byte-counted copies —
      # they split on '\n' regardless of any NUL elsewhere in the file — so a
      # source file's NUL byte (the actual case: `commit-identity-guard.cjs`,
      # one NUL in a string literal) survives the stamping intact instead of
      # being delivered as a line feed.
      # Same no-trailing-newline gap as the frontmatter branch above (#446
      # review round 1): if the WHOLE FILE is exactly one line (the shebang,
      # nothing else) with no trailing '\n', `head -n1` does not add one
      # either, and the header would land glued directly onto the shebang
      # (`#!/bin/shHEADERLINE`) instead of starting on line 2. FIRST_EOL (set
      # by the builtin `read` above) says whether line 1 ended in a newline; it
      # is exact for every byte value, a NUL last byte included, which a raw
      # `$(tail -c1 ...)` capture is not: command substitution silently drops a
      # NUL and would misread it as already newline-terminated (#446 review
      # round 2).
      {
        head -n1 "$RAW_TMP"
        [ "$FIRST_EOL" -eq 1 ] || printf '\n'
        printf '%s\n' "$HEADER"
        tail -n +2 "$RAW_TMP"
      } > "$DEST_ABS"
    else
      { printf '%s\n' "$HEADER"; cat "$RAW_TMP"; } > "$DEST_ABS"
    fi
    # Carry the source file's executable bit across (the drift guard and the
    # hooks are run as scripts in the consumer): collected in the first pass,
    # applied to the whole layer at once after this loop.
  done

  # The executable bit, on disk and in the git index. The filesystem chmod alone is
  # not enough on a `core.filemode=false` checkout (the default on a
  # Windows clone): git ignores the on-disk executable bit entirely there,
  # so any later `git add`/`git add -A` (e.g. tooling/apply.sh's commit
  # step) would stage these files as 100644 regardless of the chmod. Set the
  # bit explicitly IN THE GIT INDEX too, sourced from the tag's own
  # `git ls-tree` mode — never a hardcoded file list — so it survives that
  # later staging. `git add --chmod=+x` stages content+mode together and,
  # once set, the mode is index-authoritative under `core.filemode=false`:
  # a subsequent content-only `git add -A` does not reset it back to 644.
  # On a `core.filemode=true` (Linux) checkout the RESULTING mode is the
  # same 100755 the filesystem chmod above would already have produced on
  # its own, so there is no mode conflict there. That is not the same as a
  # no-op, though — unlike the true no-ops elsewhere in this script (see
  # step 4's header), this call stages these files' content+mode into the
  # TARGET's git index on every platform, Linux included, which it did not
  # do before. That side effect is deliberate (it is what makes the mode
  # survive tooling/apply.sh's later `git add -A` commit step), but real:
  # see that script's drift-self-check-failure recovery hint for what it
  # means for a target left with only a partial sync.
  if [ "${#EXEC_REL[@]}" -gt 0 ]; then
    (cd "$TARGET" && chmod +x "${EXEC_REL[@]}")
    if [ "$TARGET_IS_GIT" -eq 1 ]; then
      git -C "$TARGET" add --chmod=+x -- "${EXEC_REL[@]}"
    fi
  fi

  # Hash via relative paths with the target repo as cwd (not the absolute
  # $DEST_ABS): on Windows an absolute path mixes '\' and '/' separators,
  # which GNU sha256sum treats as "filename needs escaping" and prefixes the
  # digest with a stray backslash. cd'ing in keeps the hashed path identical
  # to $DEST_REL — the exact string stored in the manifest. One sha256sum for
  # the whole layer; only the digests are kept from its output, and each is
  # paired with its $DEST_REL below, so the manifest line format never depends
  # on the tool's own text/binary-mode marker.
  (cd "$TARGET" && sha256sum "${LAYER_DEST[@]}") | awk '{ print $1 }' > "$TMP_FILES.sums"
  IDX=0
  while IFS= read -r HASH; do
    # Only a bare 64-hex digest is ever written: a malformed sha256sum line (an escaped name's leading
    # backslash, an error text) must stop the run, never reach the manifest.
    case "$HASH" in
      *[!0-9a-f]*|"")
        echo "ERROR: sha256sum printed a malformed digest for ${LAYER_DEST[IDX]:-<none>}: $HASH" >&2
        exit 1
        ;;
    esac
    if [ "${#HASH}" -ne 64 ]; then
      echo "ERROR: sha256sum printed a malformed digest for ${LAYER_DEST[IDX]:-<none>}: $HASH" >&2
      exit 1
    fi
    printf '%s  %s\n' "$HASH" "${LAYER_DEST[IDX]}" >> "$TMP_FILES.hashes"
    journal "$HASH" "${LAYER_DEST[IDX]}"
    IDX=$((IDX + 1))
  done < "$TMP_FILES.sums"
  if [ "$IDX" -ne "${#LAYER_DEST[@]}" ]; then
    echo "ERROR: hashed $IDX files, expected ${#LAYER_DEST[@]} (layer $LAYER)" >&2
    exit 1
  fi
done

# Prune files the previous sync vendored and this one no longer does. The
# candidate set is EXACTLY the previous manifest's path list — never a walk of
# .claude/ — so a consumer's own files (AGENTS.md, agent_config.md, hooks it
# added itself) can never be caught by this, even by accident. The extra
# `.claude/` guard below is belt-and-braces against a hand-mangled manifest.
awk '{ print $2 }' "$TMP_FILES.hashes" | sort > "$TMP_FILES.new"
comm -23 "$TMP_FILES.old" "$TMP_FILES.new" > "$TMP_FILES.stale"
while IFS= read -r STALE_REL; do
  [ -n "$STALE_REL" ] || continue
  case "$STALE_REL" in
    .claude/*) ;;
    *)
      echo "WARNING: manifest path outside .claude/ not removed: $STALE_REL" >&2
      continue
      ;;
  esac
  if [ -f "$TARGET/$STALE_REL" ]; then
    rm -f "$TARGET/$STALE_REL"
    journal gone "$STALE_REL"
    echo "Removed stale vendored file (no longer part of [$LAYERS] at $TAG): $STALE_REL"
    # Drop the directory too if the removal emptied it (e.g. a dropped
    # stack/<name> layer); rmdir refuses on a non-empty directory, so this can
    # never take anything else with it.
    rmdir -p "$(dirname "$TARGET/$STALE_REL")" 2>/dev/null || true
    # A role whose layer was deselected keeps its seeded, project-owned patterns file (VEN-ROLE-10):
    # it may hold the project's answers, so it is reported, never removed.
    case "$STALE_REL" in
      .claude/skills/*/SKILL.md)
        STALE_PATTERNS="$(dirname "$STALE_REL")/project_patterns.md"
        [ ! -f "$TARGET/$STALE_PATTERNS" ] || echo "Kept project-owned $STALE_PATTERNS (its role is no longer vendored; delete it by hand if unwanted)"
        ;;
    esac
  fi
done < "$TMP_FILES.stale"

{
  echo "# instructions.yml — vendoring manifest (generated by agent-core bootstrap.sh)"
  echo "#"
  echo "# This file is a sha256sum(1)-compatible checksum manifest: '#'-prefixed lines"
  echo "# are comments (ignored by sha256sum -c); every other line is"
  echo "# '<sha256>  <path-relative-to-repo-root>', the hash of the file AS IT LIES ON"
  echo "# DISK (VENDORED header included). Recompute and compare with:"
  echo "#   sha256sum -c --strict .claude/instructions.yml   (run from the repo root)"
  echo "#"
  echo "# source: $SOURCE_URL"
  echo "# tag: $TAG"
  echo "# layers: $LAYERS"
  # Regenerated from the target's project-layout.json on every run, never carried forward: the line is the
  # record of the file at this sync, which the drift guard compares the file against. Nothing is written for
  # the repository root, so such a manifest stays byte-identical to one written without the feature.
  if [ -n "$APP_ROOT_VALUE" ]; then
    echo "# app-root: $APP_ROOT_VALUE"
  fi
  # Carried forward verbatim from whatever this consumer already had, never
  # computed here — see this variable's own read comment above for why.
  # Omitted entirely when absent/empty, exactly as it arrived: never an
  # invented empty line, since "absent" and "empty" are the same "feature
  # off" state this line's own consumer (agent-layers-sync.sh) also treats
  # identically.
  if [ -n "$AGENT_LAYERS_LINE" ]; then
    echo "# agent-layers: $AGENT_LAYERS_LINE"
  fi
  echo "#"
  echo "# Do not hand-edit this file — re-run bootstrap.sh to regenerate it."
  sort -k2 "$TMP_FILES.hashes"
} > "$MANIFEST_ABS"
journal "$(content_id "$MANIFEST_REL")" "$MANIFEST_REL"
rm -f "$TMP_FILES.hashes"

echo "Vendored layers [$LAYERS] from $SOURCE_URL@$TAG into $TARGET/.claude/"
echo "Manifest written: $MANIFEST_REL"

# ---------------------------------------------------------------------------
# Step 4 — consumer wiring for the `tooling` layer.
#
# Vendoring the tooling files is only half the job: the drift guard has to be
# CALLED by the consumer's pipeline and the hooks have to be REGISTERED in its
# settings.json. Both are done here, idempotently, so onboarding is one command
# and a re-sync never asks the consumer to hand-edit anything.
#
# Both writers follow the same discipline: they own a clearly delimited region
# or set of keys (a marker-delimited block in .gitlab-ci.yml; specific hook
# entries in settings.json, PLUS the two notification-default keys — those
# set only when absent, see wire_settings_json below), replace exactly that
# region/those keys, leave everything else untouched, and rewrite the file
# only when the result actually differs — so a re-run at the same tag is a
# byte-identical no-op.
# ---------------------------------------------------------------------------

# Seed every hook named in CI_PROJECT_HOOKS (discovered above, from the
# spliced fragments' own `extends:` lines) into $1 — the consumer's OWN
# content, i.e. $TARGET/.gitlab-ci.yml minus the agent-core managed block —
# but ONLY when that exact hook name is not already a top-level key there.
# Appends only, never rewrites a line already present: a hand-filled hook, or
# one this same function seeded on an earlier run, survives byte-for-byte —
# the identical "seed only when absent, never overwrite" contract Step 5
# below already applies to project_params.md et al., just on a fragment
# inside a file this script also rewrites wholesale elsewhere, rather than on
# a whole file. Presence detection is scoped to THIS FILE alone, deliberately
# never resolving an `include:` chain (decided in session, Task #120): a
# consumer who moves the hook into an included file gets re-seeded here, and
# the resulting duplicate top-level key is a loud GitLab CI lint failure the
# consumer sees immediately — accepted deliberately rather than this script
# (or the drift guard) having to keep resolving an include chain forever.
seed_ci_project_hooks() {
  local remainder="$1" hook

  [ "${#CI_PROJECT_HOOKS[@]}" -gt 0 ] || return 0

  for hook in "${CI_PROJECT_HOOKS[@]}"; do
    if [ -s "$remainder" ] && grep -qE "^${hook}:" < <(tr -d '\r' < "$remainder"); then
      continue
    fi
    {
      [ -s "$remainder" ] && echo ""
      echo "# project-owned - edit freely; agent-core never regenerates this"
      # NOT "${hook}: {}" — confirmed live on this GitLab CE (Task #120,
      # scratch branch scratch/120-ci-hook-probe, CI Lint API): a
      # dot-prefixed hidden job whose entire value is an empty mapping is
      # REJECTED ("jobs:<hook> config can't be blank"), even though GitLab
      # never runs it as a standalone job. "variables: {}" is the minimal
      # value that lints clean AND merges into the extending job as a
      # genuine no-op (an empty variables map adds nothing) — confirmed by
      # the same live check: merged_yaml for a job extending this hook is
      # identical, modulo the added empty `variables: {}` key, to the same
      # job with no `extends:` at all.
      echo "${hook}:"
      echo "  variables: {}"
    } >> "$remainder"
    echo "CI wiring: seeded project-owned hook '$hook' outside the managed block (edit freely; never regenerated)"
  done
}

wire_gitlab_ci() {
  local ci_abs="$TARGET/.gitlab-ci.yml"
  local remainder new_file has_content stage emit_stages
  remainder="$(mktemp)"
  new_file="$(mktemp)"

  # Marker consistency and a colliding consumer job were already validated by
  # preflight_tooling(), before anything was written into the target.
  ci_strip_managed_block "$ci_abs" "$remainder"

  # Stage detection reads a COPY of the remainder with every project-owned
  # hook block filtered out (ci_content_without_project_hooks() above) —
  # never $remainder itself, and regardless of whether a hook is present yet
  # this run or not: a hook is a hidden job nothing ever runs on its own, so
  # its presence (whether seed_ci_project_hooks() below wrote it on THIS run,
  # an earlier run, or the consumer filled it in by hand) must never flip the
  # "does the consumer have any real content of their own?" decision. Without
  # this filter, the run right after the one that first seeds a hook would
  # see that hook sitting in $remainder and flip stage from "verify" (nothing
  # of the consumer's own yet) to the four-stage default list — a
  # self-inflicted, non-idempotent side effect of seeding, not a genuine
  # change in what the consumer wrote. The decision itself (and the refusal of
  # a fragment stage the consumer's own `stages:` lacks) lives in
  # plan_ci_stages() / preflight_ci_stages(), run before the first write.
  plan_ci_stages "$remainder"
  stage="$CI_STAGE"
  emit_stages="$CI_STAGE_PLAN"

  # An `include:` may declare the stage list, which this script cannot read
  # (the included file may be remote), so it neither writes `stages:` nor
  # refuses; one warning line names what the included list must contain.
  if [ "$CI_STAGE_PLAN" = "include" ] && [ "${#CI_FRAGMENT_PATHS[@]}" -gt 0 ]; then
    # The stage of the block's own jobs, and of every fragment job that extends `.agent-core-stage`, comes first.
    local warn_stages="$stage" warn_path warn_stage
    for warn_path in "${CI_FRAGMENT_PATHS[@]}"; do
      while IFS= read -r warn_stage; do
        [ -n "$warn_stage" ] || continue
        # GitLab's own `.pre` and `.post` are in every pipeline: an included list never declares them.
        case "$warn_stage" in .pre|.post) continue ;; esac
        case " $warn_stages " in *" $warn_stage "*) ;; *) warn_stages="${warn_stages:+$warn_stages }$warn_stage" ;; esac
      done < <(ci_fragment_stages "$warn_path")
    done
    echo "WARNING: CI wiring: $ci_abs has an 'include:' and no 'stages:', so none is written; the included 'stages:' must declare: $warn_stages"
  fi

  # Seed any project-owned hook a spliced fragment references, THEN decide
  # "is there anything to keep?" — deliberately in that order, so a consumer
  # that had nothing of its own yet still gets its freshly seeded hook
  # printed as "consumer content" ahead of the managed block, with the same
  # blank-line separator any other consumer content gets.
  seed_ci_project_hooks "$remainder"
  if [ -s "$remainder" ]; then has_content=1; else has_content=0; fi

  {
    if [ "$has_content" -eq 1 ]; then
      # Consumer content first, with trailing blank lines collapsed away so the
      # spacing before the block is identical on every run.
      #
      # -v BINMODE=3 (Task #399, same fix as wire_gitattributes()'s identical
      # awk pass, Task #398): this is a THIRD, independent awk invocation
      # reading foreign content on the Windows gawk PC port — the same
      # text-mode CR-stripping hazard strip_managed_block() (via
      # ci_strip_managed_block()) already carries the fix for, not something
      # that fix covers here, since this awk never calls strip_managed_block()
      # itself. Without this, a CRLF foreign job in the consumer's own
      # .gitlab-ci.yml survives strip_managed_block()'s own fix intact into
      # $remainder, but is silently rewritten to LF right here when
      # re-printed — verified end-to-end through the real wire_gitlab_ci():
      # the strip_managed_block() fix alone is NOT sufficient, the identical
      # lesson #398 already drew for wire_gitattributes().
      awk -v BINMODE=3 '
        /^[[:space:]]*$/ { pending++; next }
        { while (pending > 0) { print ""; pending-- } print }
      ' "$remainder"
      echo ""
    fi
    echo "$CI_BEGIN"
    echo "# Regenerated by agent-core's bootstrap.sh on every sync of the \`tooling\`"
    echo "# layer (currently agent-core@$TAG). Anything written INSIDE this block is"
    echo "# lost on the next sync — keep your own jobs outside it."
    echo "#"
    echo "# instructions-drift runs the VENDORED drift guard and reads nothing but files"
    echo "# already in this repository: no network call to agent-core at CI time, and no"
    echo "# second pin (\`include: project: ... ref:\`) that could drift away from"
    echo "# .claude/instructions.yml — the manifest is the single pin."
    echo "#"
    echo "# sync-instructions is a manual (when: manual) button: press it to clone"
    echo "# agent-core at a resolved tag (the AGENT_CORE_TAG pipeline variable, else the"
    echo "# latest tag) and run THAT clone's tooling/apply.sh, then push the result branch"
    echo "# and open a bump-MR. This one DOES talk to the network — that is the point of"
    echo "# the button. Requires the masked group-level AGENT_CORE_SYNC_TOKEN CI/CD"
    echo "# variable (api + write_repository); see .claude/tooling/sync-instructions.sh"
    echo "# for the full contract."
    echo "#"
    echo "# interruptible policy (applied here identically to how"
    echo "# it was applied to agent-core's own .gitlab-ci.yml): auto_cancel_pending_pipelines"
    echo "# only actually cancels a still-running pipeline's job when that job itself is"
    echo "# marked interruptible: true (default false) — the setting alone does not do"
    echo "# it. instructions-drift only reads files already in the repository and"
    echo "# computes a hash comparison, so it is safe to kill mid-run and is marked"
    echo "# interruptible: true. sync-instructions is deliberately NOT marked: it pushes a"
    echo "# result branch and opens a bump-MR (an external write an aborted mid-push"
    echo "# would leave half-done), and separately, interruptible: true has no effect on a"
    echo "# when: manual job on this GitLab version anyway (measured empirically —"
    echo "# recorded in stack/java/ci/qodana.yml's own header), so marking it would be a"
    echo "# no-op even if the write concern were set aside."
    if [ "$emit_stages" = "verify" ] || [ "$emit_stages" = "default" ]; then
      echo ""
      echo "stages:"
      if [ "$emit_stages" = "default" ]; then
        # GitLab's default list plus verify (the stage the layer fragments
        # use): jobs of the consumer's that name no stage keep working.
        echo "  - build"
        echo "  - test"
      fi
      echo "  - verify"
      if [ "$emit_stages" = "default" ]; then
        echo "  - deploy"
      fi
    fi
    echo ""
    # Both jobs run on the base image of the consumer's own registry (agent-core-base, an exact tag) and install
    # nothing: a tool installed on every run makes the job depend on a third-party package mirror on every run,
    # and the image already holds what the two scripts need. The image is named by the variable
    # AGENT_CORE_BASE_IMAGE, set as a job variable here so a consumer overrides it with a group or project
    # CI/CD variable (those win over a job-level `variables:` entry) and points it at an image of its own. The
    # packages each script needs are declared in its `# apk-deps:` header line; the Dockerfile of the image must
    # install all of them (fact VEN-WIRE-13). The tag below is raised together with the Dockerfile of the image
    # and with every other reference to it (fact TOOL-IMG-7).
    #
    # The image is built by the consumer's own pipeline: the job agent-core-base-image-build extends the template
    # `.container-image-build` (spliced from core next to the layer fragments), builds the vendored Dockerfile
    # into $CI_REGISTRY_IMAGE when that tag is absent and ends at once when it is there. Every job on the image
    # lists it in `needs:` (facts TOOL-IMG-8, TOOL-IMG-13, TOOL-IMG-14). It sits in `.pre`, a stage no
    # `stages:` list declares, so it fits every consumer's pipeline layout.
    #
    # `diffutils` is not needed: instructions-drift.sh's `diff -u` runs inside `if ! diff -u manifest actual`, and
    # busybox's own `diff` produces a correct unified diff for an orphan file. Busybox's `sha256sum` genuinely lacks
    # `-c --strict`, so `coreutils` (GNU sha256sum) is in the image, and so is `git`: the drift guard's check 2
    # enumerates the vendored set with `git ls-files`, a hard dependency with no fallback.
    echo "agent-core-base-image-build:"
    echo "  extends: .container-image-build"
    echo "  stage: .pre"
    echo "  variables:"
    echo "    IMAGE_BUILD_DOCKERFILE: \".claude/images/agent-core-base/Dockerfile\""
    echo "    IMAGE_BUILD_CONTEXT: \"\$CI_PROJECT_DIR/.claude/images/agent-core-base\""
    echo "    IMAGE_BUILD_IMAGE: \"\$CI_REGISTRY_IMAGE/agent-core-base\""
    echo "    IMAGE_BUILD_TAG: \"$BASE_IMAGE_TAG\""
    echo "    IMAGE_BUILD_SKIP_IF_PRESENT: \"1\""
    # The three jobs of the block carry the leading exclusion rule of a pipeline created for one on-demand job
    # (a variable ONDEMAND_JOB on the api source), so that pipeline holds no job of agent-core's but the layer's own.
    echo "  rules:"
    echo "    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'"
    echo "      when: never"
    echo "    - when: on_success"
    echo ""
    # The stage of the drift job for a spliced fragment job that names none of its own: it extends this hidden job, so its text is copied
    # unchanged and it asks the project's `stages:` for nothing the block's own jobs do not (fact TOOL-TEST-16).
    echo ".agent-core-stage:"
    echo "  stage: $stage"
    echo ""
    echo "instructions-drift:"
    echo "  stage: $stage"
    echo "  interruptible: true"
    echo "  needs: [agent-core-base-image-build]"
    echo "  image: \$AGENT_CORE_BASE_IMAGE"
    echo "  variables:"
    echo "    AGENT_CORE_BASE_IMAGE: \"\$CI_REGISTRY_IMAGE/agent-core-base:$BASE_IMAGE_TAG\""
    echo "  rules:"
    echo "    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'"
    echo "      when: never"
    echo "    - when: on_success"
    echo "  script:"
    echo "    - sh .claude/tooling/instructions-drift.sh"
    echo ""
    echo "sync-instructions:"
    echo "  stage: $stage"
    echo "  needs: [agent-core-base-image-build]"
    echo "  image: \$AGENT_CORE_BASE_IMAGE"
    echo "  variables:"
    echo "    AGENT_CORE_BASE_IMAGE: \"\$CI_REGISTRY_IMAGE/agent-core-base:$BASE_IMAGE_TAG\""
    # Manual stays a button that never blocks the pipeline: under `rules:` a manual job blocks unless allow_failure is true.
    echo "  rules:"
    echo "    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'"
    echo "      when: never"
    echo "    - when: manual"
    echo "      allow_failure: true"
    echo "  script:"
    echo "    - bash .claude/tooling/sync-instructions.sh"

    # Every selected layer's own CI job fragment (<layer>/ci/*.yml), spliced
    # verbatim, in the deterministic order CI_FRAGMENT_LAYERS[]/CI_FRAGMENT_PATHS[]
    # were populated in (layer order, then file name) by discover_ci_fragments()
    # in the preflight above — namespacing and every collision were already
    # validated there, before the first byte of this run was written anywhere.
    # Re-reading the tag here (rather than caching content from the preflight
    # pass) keeps this function self-contained; the tag's objects are
    # immutable within one invocation, so the two reads always agree.
    local frag_i frag_layer frag_path frag_text frag_prefix
    local APP_ROOT_TOKEN='@app-root/'
    for frag_i in "${!CI_FRAGMENT_PATHS[@]}"; do
      frag_layer="${CI_FRAGMENT_LAYERS[$frag_i]}"
      frag_path="${CI_FRAGMENT_PATHS[$frag_i]}"
      echo ""
      echo "# --- CI fragment from layer '$frag_layer': $frag_path (spliced verbatim) ---"
      # $(...) strips only trailing newline characters (never other trailing
      # whitespace), and printf then adds exactly one back — normalizing a
      # fragment with no final newline without touching its content, so the
      # next iteration's blank-line separator can never land glued onto the
      # fragment's last line.
      # A root-anchored path is marked in the fragment by the explicit token `@app-root/` (never guessed from
      # the text of a path). It becomes "<appRoot>/" below the application root and nothing for the repository
      # root, so the token never reaches .gitlab-ci.yml and, for the repository root, the block is the one
      # spliced from the same fragment with every token deleted. The vendored copy keeps the token.
      frag_text="$(git -C "$SOURCE_REPO" show "$TAG:$frag_path")"
      frag_prefix=""
      # ${...:-}: a harness that runs this function alone (the tests extract it) does not define the variable.
      [ -z "${APP_ROOT_VALUE:-}" ] || frag_prefix="$APP_ROOT_VALUE/"
      # A script line that ends with the comment `# @app-root-only` exists for a non-root application root only:
      # the token alone cannot add an option and still leave the root block unchanged. Below a non-root value the
      # comment and the spaces before it are dropped (the token of the line is replaced below); for the repository
      # root the whole line goes, its line break included. Read at the end of a line only, so a line without it is
      # never touched. Done before the token step so a removed line's token never matters.
      # A comment needs at least one space or tab before the `#` (in a shell `x# y` is no comment), and a carriage
      # return after the marker (a CRLF fragment) does not hide it: the CR is a literal byte in the pattern, so the
      # verdict does not depend on whether this platform's sed strips it. A kept line keeps its CR.
      local frag_cr
      frag_cr="$(printf '\r')"
      if [ -n "$frag_prefix" ]; then
        frag_text="$(printf '%s\n' "$frag_text" | sed "s/[[:space:]][[:space:]]*# @app-root-only\(${frag_cr}\{0,1\}\)\$/\1/")"
      else
        frag_text="$(printf '%s\n' "$frag_text" | sed "/[[:space:]]# @app-root-only${frag_cr}\{0,1\}\$/d")"
      fi
      printf '%s\n' "${frag_text//"$APP_ROOT_TOKEN"/$frag_prefix}"
    done

    echo "$CI_END"
  } > "$new_file"

  if [ -f "$ci_abs" ] && cmp -s "$new_file" "$ci_abs"; then
    echo "CI wiring: .gitlab-ci.yml already up to date (unchanged)"
  else
    cp "$new_file" "$ci_abs"
    if [ "${#CI_FRAGMENT_PATHS[@]}" -gt 0 ]; then
      echo "CI wiring: instructions-drift + sync-instructions jobs, plus ${#CI_FRAGMENT_PATHS[@]} layer CI fragment job(s), written to .gitlab-ci.yml (stage: $stage)"
    else
      echo "CI wiring: instructions-drift + sync-instructions jobs written to .gitlab-ci.yml (stage: $stage)"
    fi
  fi
  rm -f "$remainder" "$new_file"
}

# Whether the TARGET tree contains any *.bat file (case-insensitive, .git
# excluded) — decides whether the managed .gitattributes block below adds a
# `*.bat text eol=crlf` line. Measured per target rather than assumed (Task
# #398): agent-core's own tree carries zero .bat files at the time this was
# written, and a rule for a pattern that matches nothing is dead weight in
# every consumer's own .gitattributes. `.git` is pruned so an unrelated .bat
# blob sitting only in history (not checked out) never counts.
target_has_bat_files() {
  grep -q . < <(find "$TARGET" -path "$TARGET/.git" -prune -o -type f -iname '*.bat' -print 2>/dev/null)
}

# Consumer wiring for .gitattributes (Task #398) — the same marker-delimited,
# insert-or-update-in-place discipline wire_gitlab_ci() above already
# established, reused via strip_managed_block() rather than reinvented.
#
# The one property that matters more than the block's own content: a
# consumer's own .gitattributes rules, above and/or below the managed block,
# survive byte-for-byte. This function never reads, interprets or reorders
# consumer content — it only strips ITS OWN previously-written block out (by
# marker, not by guessing at content) and re-appends a freshly generated one,
# exactly like wire_gitlab_ci() does for .gitlab-ci.yml.
#
# Block content: `* text=auto eol=lf` normalizes text files to LF in the
# repository regardless of what platform checks them in; `*.sh text eol=lf`
# additionally forces LF on checkout too, so a shell script never comes back
# CRLF on a Windows checkout even with core.autocrlf=true (the exact gap
# #398 measured: no repository under this ecosystem declared this, so the
# checkout-time behaviour depended entirely on whichever git config happened
# to be set on whoever's machine last committed). `*.bat text eol=crlf` is
# added only when target_has_bat_files() finds one — a rule for a pattern
# that never matches anything in a given consumer is not seeded there.
wire_gitattributes() {
  local gitattr_abs="$TARGET/.gitattributes"
  local remainder new_file has_bat

  remainder="$(mktemp)"
  new_file="$(mktemp)"

  strip_managed_block "$gitattr_abs" "$GITATTR_BEGIN" "$GITATTR_END" "$remainder"

  if target_has_bat_files; then has_bat=1; else has_bat=0; fi

  {
    if [ -s "$remainder" ]; then
      # Consumer content first, with trailing blank lines collapsed away so
      # the spacing before the block is identical on every run — the same
      # normalization wire_gitlab_ci() applies to its own remainder.
      #
      # -v BINMODE=3 (rework, Task #398): this is a SECOND, independent awk
      # invocation reading foreign content on the Windows gawk PC port — the
      # identical text-mode CR-stripping hazard strip_managed_block() has,
      # not something that fix already covers, since this awk never calls
      # strip_managed_block() itself. Without this, a CRLF foreign line
      # survives strip_managed_block()'s own fix intact into $remainder, but
      # is silently rewritten to LF right here when re-printed — verified
      # end-to-end through the real wire_gitattributes(): the
      # strip_managed_block() fix alone was NOT sufficient.
      awk -v BINMODE=3 '
        /^[[:space:]]*$/ { pending++; next }
        { while (pending > 0) { print ""; pending-- } print }
      ' "$remainder"
      echo ""
    fi
    echo "$GITATTR_BEGIN"
    echo "# Regenerated by agent-core's bootstrap.sh on every sync of the \`tooling\`"
    echo "# layer (currently agent-core@$TAG). Anything written INSIDE this block is"
    echo "# lost on the next sync — keep your own rules outside it."
    echo "#"
    echo "# Nothing declares this repository's own line endings by default, so"
    echo "# behaviour then depends entirely on whichever"
    echo "# git configuration happens to be set on whoever's machine commits, and a"
    echo "# single committed CRLF blob breaks a Linux-image CI job outright rather"
    echo "# than merely looking odd in a diff."
    echo "* text=auto eol=lf"
    echo "*.sh text eol=lf"
    if [ "$has_bat" -eq 1 ]; then
      echo "*.bat text eol=crlf"
    fi
    echo "$GITATTR_END"
  } > "$new_file"

  if [ -f "$gitattr_abs" ] && cmp -s "$new_file" "$gitattr_abs"; then
    echo "gitattributes wiring: .gitattributes already up to date (unchanged)"
  else
    cp "$new_file" "$gitattr_abs"
    echo "gitattributes wiring: managed line-ending block written to .gitattributes"
  fi
  rm -f "$remainder" "$new_file"
}

# Consumer wiring for .gitignore (Task #616, Issue #615 half 1) — the same
# marker-delimited, insert-or-update-in-place discipline wire_gitattributes()
# above already established, reused here via strip_managed_block() rather
# than reinvented: a third managed-block file, deliberately never a third
# mechanism.
#
# The one property that matters more than the block's own content: a
# consumer's own .gitignore entries, above and/or below the managed block,
# survive byte-for-byte. This function never reads, interprets or reorders
# consumer content — it only strips ITS OWN previously-written block out (by
# marker, not by guessing at content) and re-appends a freshly generated one,
# exactly like wire_gitattributes() does for .gitattributes.
#
# Block content, six entries. `.claude/worktrees/` — the Claude Code harness
# materializes one linked git worktree there per dispatched sub-session, under
# `isolation: "worktree"` (workflow.md §11's isolation default; see
# field-notes.md §7 for the underlying mechanics). That directory is
# per-checkout, throwaway sub-session state and must never be committed; Issue
# #615 measured that, absent a tracked .gitignore entry, the only thing
# keeping it out of a consumer's own `git add`/status is `.git/info/exclude`
# — written by the harness itself, per-checkout, untracked, and therefore
# absent from a fresh clone and from CI (the exact gap
# tooling/check-shared-checkout.sh, Issue #615's other half, measures).
# `.claude/version-check-cache.json` (Task #637, Issue #635) — the
# version-check.cjs SessionStart hook's own per-checkout cache of the last
# successful agent-core latest-tag lookup, used to warn from that cache when
# the hook's own live lookup times out. Likewise per-checkout, throwaway, and
# must never be committed. `.claude/.version-check-cache.json.*.tmp`
# (Task #637 rework round 1) — that same hook's own atomic-write temp file,
# for the rare path where a rename failure leaves one behind and the hook's
# own best-effort cleanup could not run either (e.g. the process was killed
# mid-write); the hook cleans this up itself whenever it can, this entry is
# only the backstop.
# `temp_md/`, `.claude/secrets/` and `.claude/agent_config.md` (Task #685,
# Issue #682) — the three paths the instructions forbid committing: agent
# scratch/run state, the per-role PAT files, and the machine-local agent
# configuration. Previously this was only a sentence of prose in workflow.md;
# nothing made it true in a consumer, so a consumer whose own .gitignore
# lacked them could commit a credential. Seeding them here, in the same
# managed block, makes the rule mechanical on every bootstrap/sync run.
wire_gitignore() {
  local gitignore_abs="$TARGET/.gitignore"
  local remainder new_file

  remainder="$(mktemp)"
  new_file="$(mktemp)"

  strip_managed_block "$gitignore_abs" "$GITIGNORE_BEGIN" "$GITIGNORE_END" "$remainder"

  {
    if [ -s "$remainder" ]; then
      # Consumer content first, with trailing blank lines collapsed away so
      # the spacing before the block is identical on every run — the same
      # normalization wire_gitattributes() applies to its own remainder.
      #
      # -v BINMODE=3: the identical Windows Git-Bash gawk PC-port
      # text-translation hazard wire_gitattributes()'s own equivalent pass
      # carries the fix for (see that function's own header) — a second,
      # independent awk invocation reading foreign content, not something the
      # strip_managed_block() fix above already covers on its own.
      awk -v BINMODE=3 '
        /^[[:space:]]*$/ { pending++; next }
        { while (pending > 0) { print ""; pending-- } print }
      ' "$remainder"
      echo ""
    fi
    echo "$GITIGNORE_BEGIN"
    echo "# Regenerated by agent-core's bootstrap.sh on every sync of the \`tooling\`"
    echo "# layer (currently agent-core@$TAG). Anything written INSIDE this block is"
    echo "# lost on the next sync — keep your own entries outside it."
    echo "#"
    echo "# Materialized by the Claude Code harness itself, never this project: one"
    echo "# linked git worktree per dispatched sub-session, under isolation:"
    echo "# \"worktree\" (workflow.md §11's isolation default). Per-checkout,"
    echo "# throwaway sub-session working state — never committed."
    echo ".claude/worktrees/"
    echo "#"
    echo "# Per-checkout cache written by the version-check.cjs SessionStart"
    echo "# hook: the last successful agent-core latest-tag lookup, used to"
    echo "# warn from cache when a live lookup times out. Advisory,"
    echo "# regenerated at session start, never committed. The second"
    echo "# pattern covers that same hook's own leftover temp file from an"
    echo "# interrupted atomic write (killed process, full disk, ...) —"
    echo "# best-effort cleaned up by the hook itself, but never relied on."
    echo ".claude/version-check-cache.json"
    echo ".claude/.version-check-cache.json.*.tmp"
    echo "#"
    echo "# Never committed: agent scratch/run state, the per-role GitLab PAT"
    echo "# files, and the machine-local agent configuration."
    echo "temp_md/"
    echo ".claude/secrets/"
    echo ".claude/agent_config.md"
    echo "$GITIGNORE_END"
  } > "$new_file"

  if [ -f "$gitignore_abs" ] && cmp -s "$new_file" "$gitignore_abs"; then
    echo "gitignore wiring: .gitignore already up to date (unchanged)"
  else
    cp "$new_file" "$gitignore_abs"
    echo "gitignore wiring: managed block written to .gitignore"
  fi
  rm -f "$remainder" "$new_file"
}

wire_settings_json() {
  local settings_abs="$TARGET/.claude/settings.json"
  local merge_js
  # `node` was already verified as a precondition, before anything was written
  # into the target — see preflight_tools() near the top of this script.
  merge_js="$(mktemp)"
  # A JSON read-merge-write, done with a JSON parser rather than sed/awk: the
  # consumer's other settings (model, permissions, its own hooks) must survive
  # untouched. Identification is by SCRIPT FILENAME, not by full path, so a
  # hook entry already present under another directory is recognised and
  # never duplicated; no settings-entry migration from an older
  # .claude/hooks/ layout is performed (removed in Task #405). Also sets the
  # two Claude Code notification keys (agentPushNotifEnabled,
  # inputNeededNotifEnabled) and the top-level model key to true / "opus"
  # respectively, but ONLY when a key is absent — unlike the hook entries
  # above (which are always upserted to their canonical value), an existing
  # notification key (including an explicit `false`) or an existing model
  # value is the consumer's own choice and is left untouched. The absent-key
  # default pins the interactive (Architect-by-default) session to "opus" as
  # the stack's cost/capability default; an explicit consumer value or a
  # per-session `/model` override always wins.
  cat > "$merge_js" <<'NODE_EOF'
'use strict';
const fs = require('fs');
const path = require('path');
const file = process.argv[2];
const targetDir = process.argv[3];
// Optional: a file this script writes the end-of-run warning into; bootstrap.sh prints it last.
const noteFile = process.argv[4] || '';

const PRE_TOOL_USE = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/session-hygiene.cjs"',
  statusMessage: 'Session-hygiene guard (one session = one role)',
};
// The Architect core is no longer a hook: it is the output style named below, selected through the
// settings.json "outputStyle" key. A hook command that still prints the old payload is removed on re-sync.
// Only the exact commands ever shipped are retired — never a substring match, because the style path lives
// in the consumer's own namespace and a consumer hook may legitimately mention it: (1) the old payload
// entry, `cat` of architect-default.txt under the vendored or source hooks directory; (2) the stand-in
// that prints the style SOURCE file (a project keeping its own copy until it can vendor it) — once the
// style is vendored and selected, that hook would deliver the core twice.
const RETIRED_ARCHITECT_HOOK_COMMANDS = [
  /^cat "\$CLAUDE_PROJECT_DIR\/(\.claude\/)?tooling\/hooks\/architect-default\.txt"$/,
  /^cat "\$CLAUDE_PROJECT_DIR\/core\/output-styles\/architect\.md"$/,
];
function isRetiredArchitectHook(h) {
  return !!h && typeof h.command === 'string' && RETIRED_ARCHITECT_HOOK_COMMANDS.some((re) => re.test(h.command.trim()));
}
// Same pruning rule as removeMarker(): a group left empty by the removal goes too; a group holding anything
// else keeps it.
function removeRetiredArchitectHook(groups) {
  let removed = false;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (!g || !Array.isArray(g.hooks)) continue;
    const kept = g.hooks.filter((h) => !isRetiredArchitectHook(h));
    if (kept.length !== g.hooks.length) removed = true;
    g.hooks = kept;
    if (g.hooks.length === 0) groups.splice(i, 1);
  }
  return removed;
}
const ARCHITECT_OUTPUT_STYLE = 'architect';
const VERSION_CHECK = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/version-check.cjs"',
  statusMessage: 'agent-core version check',
};
const PARKED_TASKS = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/parked-tasks.cjs"',
  statusMessage: 'Parked Tasks check',
};
const SESSION_NAME = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/session-name.cjs"',
  statusMessage: 'session-name (name the session <project> · <topic>)',
};
const GLAB_IDENTITY = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/glab-identity.cjs"',
  statusMessage: 'glab-identity guard (inline GITLAB_TOKEN required)',
};
const BASH_HOST_GUARD = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/bash-host-guard.cjs"',
  statusMessage: 'bash-host-guard (deny unscoped MSYS-root find on Windows)',
};
// commit-message-guard.cjs (#276) — wired UNCONDITIONALLY, like
// BASH_HOST_GUARD above, NOT gated on mcpJsonCommitted() the way GITLAB_FENCE
// / GITLAB_SECRETS_FILE_FENCE below are: it has nothing to do with MCP
// adoption either way (`git commit` was never meant to be an MCP tool call —
// `git` is gitlab-fence.cjs's own one carve-out), so there is no "adopted
// the replacement" condition to gate on. See that hook's own header comment
// for the full rationale — do not "fix" this into consistency with its
// MCP-gated neighbours below.
const COMMIT_MESSAGE_GUARD = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/commit-message-guard.cjs"',
  statusMessage: 'commit-message-guard (deny a git commit whose message carries a closing keyword)',
};
// commit-identity-guard.cjs (#376) — wired UNCONDITIONALLY, same reasoning as
// COMMIT_MESSAGE_GUARD immediately above (its own structural model): it has
// nothing to do with MCP adoption either way (`git commit` is not, and was
// never meant to be, an MCP tool call), so there is no "adopted the
// replacement" condition to gate on. See that hook's own header comment for
// the full rationale.
const COMMIT_IDENTITY_GUARD = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/commit-identity-guard.cjs"',
  statusMessage: 'commit-identity-guard (deny a git commit whose author/committer identity does not match project_params.md §7)',
};
// git-bans-guard.cjs (#381) — wired UNCONDITIONALLY, same reasoning as
// COMMIT_MESSAGE_GUARD/COMMIT_IDENTITY_GUARD above:
// it has nothing to do with MCP adoption either way (it protects the
// network + this project's own gates via plain `git`, gitlab-fence.cjs's own
// one carve-out), so there is no "adopted the replacement" condition to gate
// on. Fires for EVERY session, not only a dispatched execution role — see
// that hook's own header comment.
const GIT_BANS_GUARD = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/git-bans-guard.cjs"',
  statusMessage: 'git-bans-guard (deny git remote set-url, a credential-shaped git argument, a force-push, or --no-verify)',
};
// vendored-file-write-fence.cjs (#382) — wired UNCONDITIONALLY, same
// reasoning as COMMIT_MESSAGE_GUARD/
// COMMIT_IDENTITY_GUARD above: it has nothing to do with MCP adoption
// either way (it protects .claude/instructions.yml's own listed paths via
// the harness's own Write/Edit tools, never a glab/curl/secrets-path
// concern), so there is no "adopted the replacement" condition to gate on.
// A SEPARATE matcher group from GITLAB_SECRETS_FILE_FENCE below (`Write|Edit`
// vs. `Read|Write|Edit|Glob|Grep`) — that hook denies a secrets-path READ
// too, this one denies only a hand EDIT of a vendored file, and each has its
// own marker/canonical object per the same upsert() collision reasoning
// GITLAB_SECRETS_FILE_FENCE's own comment already states.
const VENDORED_FILE_WRITE_FENCE = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/vendored-file-write-fence.cjs"',
  statusMessage: 'vendored-file-write-fence (deny a hand Write/Edit of a .claude/instructions.yml-listed file; fix lands in core/ or stack/<name>/)',
};
// script-allowlist-guard.cjs (#438) — wired UNCONDITIONALLY, same reasoning
// as GIT_BANS_GUARD/VENDORED_FILE_WRITE_FENCE
// above: it has nothing to do with MCP adoption either way (it reads a
// target script's own Classified header marker directly off disk, never a
// glab/curl/secrets-path concern), so there is no "adopted the replacement"
// condition to gate on. Fires for EVERY session — see that hook's own
// header comment for the full allowlist rationale and its own stated,
// unclosed hole (a deliberate wrapper script or a hand-piped shell).
const SCRIPT_ALLOWLIST_GUARD = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/script-allowlist-guard.cjs"',
  statusMessage: 'script-allowlist-guard (deny running a tooling/ script not Classified agent-facing/hybrid)',
};
// push-credential-guard.cjs (#449) — wired UNCONDITIONALLY, same reasoning
// as GIT_BANS_GUARD/SCRIPT_ALLOWLIST_GUARD above:
// it has nothing to do with MCP adoption either way (it protects the push
// credential configuration on a plain `git push`, gitlab-fence.cjs's own
// one carve-out), so there is no "adopted the replacement" condition to
// gate on. Fires for EVERY session, the Architect's own included — see
// that hook's own header comment ("THE ARCHITECT IS NOT CARVED OUT") for
// why a role-scoped hook's own role-scoping does not
// apply here.
const PUSH_CREDENTIAL_GUARD = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/push-credential-guard.cjs"',
  statusMessage: 'push-credential-guard (deny a git push whose remote is not a provisioned role remote)',
};
// after-command-hints.cjs (#698) — the one shared after-command hint hook,
// wired UNCONDITIONALLY, same reasoning as the guards above (it reads only
// the finished tool call's own payload, never a glab/curl/secrets-path
// concern). Registered ONCE here and under TWO events: a failed Bash call
// reaches a hook as PostToolUseFailure or as a PostToolUse carrying a
// non-zero exit code depending on the harness version, and the hook reads
// whichever arrived (its own header, "FAILURE DETECTION"). Later hints are
// rows in that hook's own table, never a new entry here. Matcher
// `Bash|PowerShell` (#700): the shell-trap rows also apply to PowerShell commands.
const AFTER_COMMAND_HINTS = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/after-command-hints.cjs"',
  statusMessage: 'after-command-hints (git-action hints: push after commit, own-branch reminder, placeholder-worktree recipe, failure causes, shell-trap hints)',
};
// subagent-token-journal.cjs (#539, wired for consumers by #744) — a SubagentStop hook, wired
// UNCONDITIONALLY like the guards above: it only appends the finished dispatch's own token split
// to a local journal and never fails a dispatch, so it has no MCP-adoption condition. Before #744 it
// was vendored with the `tooling` layer but never wired, so a consumer silently lacked the journal
// (report_finalize fell back to transcripts) and check-hooks-wired reported it an orphan.
const SUBAGENT_TOKEN_JOURNAL = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/subagent-token-journal.cjs"',
  statusMessage: "subagent-token-journal (append this dispatch's own token split to the local durable journal; never fails a dispatch)",
};
// dispatch-guard.cjs (#586) — wired UNCONDITIONALLY, same reasoning as
// GIT_BANS_GUARD/VENDORED_FILE_WRITE_FENCE above:
// it has nothing to do with MCP adoption either way (it reads only the
// Agent tool's own tool_input, never a glab/curl/secrets-path concern), so
// there is no "adopted the replacement" condition to gate on. Matcher
// `Agent`, not `Bash` — a separate matcher group from every guard above.
const DISPATCH_GUARD = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/dispatch-guard.cjs"',
  statusMessage: 'dispatch-guard (deny a role dispatch whose label misses the §11 grammar, role/subagent_type mismatch, or non-worktree isolation)',
};
const GITLAB_FENCE = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/gitlab-fence.cjs"',
  statusMessage: 'gitlab-fence (deny direct glab/curl/wget + PAT reads; use mcp-gitlab)',
};
// gitlab-secrets-file-fence.cjs (#273) — the file-tool sibling of
// GITLAB_FENCE above: same secrets-path property, on the Read/Write/Edit/
// Glob/Grep tools GITLAB_FENCE's own Bash matcher cannot see at all. A
// SEPARATE script/canonical object/marker, not a second matcher group
// pointed at gitlab-fence.cjs itself — see that hook's own header comment
// ("Deliberately a SEPARATE script") for why reusing the same command
// string (hence the same upsert() marker) would silently overwrite rather
// than add a group.
const GITLAB_SECRETS_FILE_FENCE = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/gitlab-secrets-file-fence.cjs"',
  statusMessage: 'gitlab-secrets-file-fence (deny secrets-path Read/Write/Edit/Glob/Grep; use mcp-gitlab)',
};
// The retired subagent status line script and the one command that ran it: the shipped row is the agent-row
// mod (the VEN-ROW facts).
const RETIRED_STATUS_LINE_SCRIPT = 'subagent-status-line.cjs';
const RETIRED_STATUS_LINE_COMMAND = 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/subagent-status-line.cjs"';

// docs-facts-impact.cjs — the PostToolUse hook of the opt-in `stack/docs` layer. Unlike every
// hook above it is vendored under the LAYER's own tree (.claude/stack/docs/tooling/hooks/), not
// .claude/tooling/hooks/, so it carries its own canonical prefix (see upsert()'s `prefix`
// argument) and is armed or removed by whether that vendored file is on disk — the layer's
// selection, already applied by this run's copy and stale-file removal steps.
const DOCS_FACTS_IMPACT_MARKER = 'docs-facts-impact.cjs';
const DOCS_FACTS_IMPACT_PREFIX = '.claude/stack/docs/tooling/hooks/';
const DOCS_FACTS_IMPACT = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/' + DOCS_FACTS_IMPACT_PREFIX + DOCS_FACTS_IMPACT_MARKER + '"',
  statusMessage: 'docs-facts-impact (after a docs edit, deliver what the edit made stale)',
};

function group(hooks, key) {
  if (!Array.isArray(hooks[key])) hooks[key] = [];
  return hooks[key];
}

// Prefix every CANONICAL hook command embeds (see PRE_TOOL_USE/SESSION_START/
// etc. above — every one of them reads its script from this exact path).
// Task #405's own fix lives entirely in the branch below: distinguishing a
// marker that is ABSENT (wire the canonical entry — unchanged behaviour) from
// a marker that is PRESENT but pointing somewhere other than this canonical
// path (leave the whole entry untouched, never touch it) from a marker that
// is present AND already at this canonical path (refresh it — unchanged
// behaviour, keeps type/shell/statusMessage fresh across a re-vendor for the
// ordinary, non-repointed consumer).
const CANONICAL_HOOK_PREFIX = '.claude/tooling/hooks/';

// Names left untouched below because their marker was found at a
// NON-canonical path — printed as one summary line after every upsert() call
// has run (see the console.log call site further down), never silently.
const nonCanonicalHooksLeftUntouched = [];

/**
 * Before #405: an existing entry matching `marker` was ALWAYS overwritten to
 * `canonical` (`Object.assign(h, canonical)`, unconditionally) — including
 * every field, `command` (hence its path) included. That is what reverted
 * this repository's own #392 decision (AGENTS.md Part 2 §1 — hooks run from
 * `tooling/hooks/...`, the SOURCE tree, never the vendored
 * `.claude/tooling/hooks/...` copy) on every single self-re-vendor: this
 * project's own `.claude/settings.json` has every hook command pointing at
 * `tooling/hooks/...`, marker-matches fine (the check is `.includes(marker)`,
 * path-agnostic), and got silently rewritten back to the canonical path
 * every time, requiring a manual restore after every release.
 *
 * The fix: an existing entry is upserted (kept fresh) ONLY when its own
 * `command` already contains the CANONICAL path
 * (`.claude/tooling/hooks/<marker>`) — i.e. it was never repointed in the
 * first place. An existing entry whose `command` contains `marker` at any
 * OTHER path is a deliberate, project-owned decision (settings.json is
 * project-owned, never vendored) and is left completely untouched: none of
 * its fields are read or written. A marker not found at all still gets the
 * canonical entry inserted fresh (`groups.push(...)` below, unchanged from
 * before) — "genuinely absent, wire it" and "present at a non-canonical
 * path, leave it" are two different findings, never conflated.
 */
function upsert(groups, marker, canonical, matcher, prefix) {
  const canonicalPrefix = prefix === undefined ? CANONICAL_HOOK_PREFIX : prefix;
  for (const g of groups) {
    if (!g || !Array.isArray(g.hooks)) continue;
    for (const h of g.hooks) {
      if (h && typeof h.command === 'string' && h.command.includes(marker)) {
        if (h.command.includes(canonicalPrefix + marker)) {
          Object.assign(h, canonical);
          if (matcher !== undefined) g.matcher = matcher;
        } else {
          nonCanonicalHooksLeftUntouched.push(marker);
        }
        return;
      }
    }
  }
  const fresh = { hooks: [Object.assign({}, canonical)] };
  groups.push(matcher !== undefined ? Object.assign({ matcher }, fresh) : fresh);
}

/**
 * Removes every hook entry matching `marker` from the given hook groups
 * in place. Returns true when at least one entry was actually removed —
 * used below to tell "was already absent" apart from "just disarmed" in
 * the log line, so a re-run stays honest either way.
 *
 * #259 rework r3 (Item 3): a group left with an EMPTY `hooks` array after
 * the filter (e.g. `{"matcher":"Bash","hooks":[]}`, the shape a
 * `gitlab-fence.cjs`-only group collapses to once its one entry is
 * removed) is now pruned from `groups` too, via `splice()` on the array
 * `group()` returned — the SAME array object `data.hooks[key]` holds, so
 * this mutates the settings.json structure the caller will serialize, not
 * a detached copy. Without this, a target that repeatedly loses and
 * regains a committed `.mcp.json` across re-vendors (ARM, DISARM, ARM,
 * DISARM, ...) accumulates one empty group per DISARM, forever — `upsert()`
 * only ever reuses or appends a group, it never notices a stale empty one
 * sitting alongside the real ones. **Pruning is scoped exactly to a group
 * that filtering left with NOTHING else in it** (`g.hooks.length === 0`,
 * checked AFTER the filter above) — a group is never spliced out merely
 * because IT was the one `marker` was found in; a group holding an
 * unrelated hook survives untouched even when `marker`'s own entry was
 * removed from that same group's `hooks` array (that entry's removal is
 * still recorded via `removed`, but the group itself stays, containing
 * only the survivor). Iterates backwards so `splice()` during the loop
 * cannot skip the element that shifts into a just-spliced index.
 */
function removeMarker(groups, marker) {
  let removed = false;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (!g || !Array.isArray(g.hooks)) continue;
    const before = g.hooks.length;
    g.hooks = g.hooks.filter(
      (h) => !(h && typeof h.command === 'string' && h.command.includes(marker)),
    );
    if (g.hooks.length !== before) removed = true;
    if (g.hooks.length === 0) groups.splice(i, 1);
  }
  return removed;
}

/**
 * `gitlab-fence.cjs` denies every direct `glab`/`curl`/`wget` call and every
 * reference to a secrets-directory path, with NO replacement for any of
 * those operations beyond `tooling/mcp-gitlab/` — a separate, manually
 * adopted MCP server (`.mcp.json`, facts MCP-REG-2..3). Its file-tool
 * sibling `gitlab-secrets-file-fence.cjs` (#273, GITLAB_SECRETS_FILE_FENCE
 * above) denies the SAME secrets-path reference on Read/Write/Edit/Glob/
 * Grep and is gated on the IDENTICAL condition below for the identical
 * reason — it has no replacement of its own either, beyond the same
 * `tooling/mcp-gitlab/` adoption. Wiring either hook unconditionally, the
 * same way as the other five (session-hygiene, glab-identity,
 * bash-host-guard, version-check — none of which
 * depends on a replacement the consumer might not have adopted
 * yet), would arm a fence over operations with no replacement for a
 * consumer that has re-vendored the `tooling` layer but not yet adopted the
 * MCP server — the same defect #270 exists to prevent, one level up: at the
 * consumer instead of the operation. #259 rework r2 (Architect decision):
 * the fence arms ONLY where its replacement is actually present.
 *
 * The signal used is whatever the target's OWN, just-vendored copy of
 * `discoverGitlabHostResult()` (`.claude/tooling/hooks/gitlab-host-discovery.cjs`
 * — the module `gitlab-fence.cjs` itself `require()`s for this exact
 * function at runtime, see that hook's own "Host discovery, fail-closed"
 * header section) reports for the target directory. **#259 rework r3
 * correction:** an earlier version of this function re-implemented a
 * WEAKER check of its own here — "is `.mcp.json`'s `mcpServers` committed
 * and non-empty" — and claimed it was "the EXACT mechanism" the hook uses;
 * it was not. That check could return true (arm the fence) for a
 * `.mcp.json` with a non-empty `mcpServers` that named no usable
 * `MCP_GITLAB_HOST` at all, or more than one distinct host — precisely the
 * inputs for which the hook's OWN `discoverGitlabHostResult()` returns
 * `{known: false}` and denies every `curl`/`wget`/`glab` call with no
 * configured-host escape hatch: the exact unconfigured-consumer failure
 * this gate exists to prevent, reached anyway because the two checks were
 * separately maintained and had quietly drifted (found by the Reviewer
 * with a scratch repo whose `.mcp.json` had a real, non-empty `mcpServers`
 * object but no `MCP_GITLAB_HOST` anywhere in it).
 *
 * The fix below does not re-implement the check a second time, correctly
 * this time — it makes correctness structural instead: this function
 * `require()`s the copy of `.claude/tooling/hooks/gitlab-host-discovery.cjs`
 * that Step 2 of THIS SAME `bootstrap.sh` run already wrote to the
 * target's own `.claude/`, moments earlier in this same process (see the
 * layer-copy loop above `wire_gitlab_ci`/`wire_settings_json`; `tooling` is
 * an ALWAYS-selected layer, so that file is always present here on a git
 * target), and calls its exported `discoverGitlabHostResult(dir)` —
 * IDENTICAL bytes to what `gitlab-fence.cjs` calls at runtime, not a
 * lookalike. There is now exactly one function body answering "does this
 * target have a determinable GitLab host", read from exactly one file, and
 * an edit to it is visibly an edit to BOTH call sites' behaviour at once.
 * A target that is not a git repository yet, has no commits yet, whose
 * `.mcp.json` is absent/malformed, or whose `mcpServers` names no usable
 * `MCP_GITLAB_HOST` (or more than one distinct one) all collapse to the
 * same `{known: false}` "not adopted" signal here — the fail-toward-
 * NOT-arming direction, deliberately: an unconfigured consumer must never
 * end up with `glab`/`curl`/`wget` denied and no replacement in reach,
 * which is exactly the failure mode this gate exists to prevent, and the
 * opposite failure direction from the hook's OWN fail-CLOSED
 * host-discovery leg (there, "can't tell" already means "deny every
 * curl/wget", because the replacement — the MCP tools — is assumed
 * present; here, "can't tell" means "don't arm at all", because presence
 * of the replacement is exactly the fact still in question). If a target's
 * vendored copy of `gitlab-host-discovery.cjs` cannot be loaded at all
 * (missing, unreadable, throws on require) this function falls back to
 * `false` — the same not-armed direction, never a guess.
 */
let discoverGitlabHostResult = null;
let discoverGitlabHostResultLoadError = null;
try {
  ({ discoverGitlabHostResult } = require(
    path.join(targetDir, '.claude', 'tooling', 'hooks', 'gitlab-host-discovery.cjs'),
  ));
} catch (e) {
  discoverGitlabHostResult = null;
  discoverGitlabHostResultLoadError = e;
}

/**
 * Returns `{ armed, ran, reason }`, never a bare boolean (Task #275). "The
 * check ran and genuinely found nothing to arm on" (no .mcp.json, one that
 * fails to parse, no/ambiguous MCP_GITLAB_HOST) and "the check itself never
 * ran at all" (the require() above failed — most commonly because targetDir
 * reached this process as a relative path instead of the absolute one
 * bootstrap.sh's own TARGET canonicalization now guarantees — or
 * discoverGitlabHostResult(dir) itself threw) are NOT the same finding: the
 * first is an ordinary, expected negative result for a consumer that has not
 * adopted tooling/mcp-gitlab/ yet; the second is a security-relevant check
 * that FAILED TO RUN and needs investigating, not "go adopt
 * tooling/mcp-gitlab/ and re-run". `ran: false` always means the caller must
 * not read `armed: false` as a real answer — that was the whole #275 defect:
 * both outcomes used to print the identical NOT-wired line.
 */
function mcpJsonCommitted(dir) {
  if (!dir) {
    return { armed: false, ran: false, reason: 'no target directory given' };
  }
  if (!discoverGitlabHostResult) {
    return {
      armed: false,
      ran: false,
      reason:
        '.claude/tooling/hooks/gitlab-host-discovery.cjs could not be loaded from ' +
        dir +
        (discoverGitlabHostResultLoadError ? ': ' + discoverGitlabHostResultLoadError.message : ''),
    };
  }
  try {
    return { armed: discoverGitlabHostResult(dir).known === true, ran: true };
  } catch (e) {
    return { armed: false, ran: false, reason: 'discoverGitlabHostResult() threw: ' + e.message };
  }
}

// Single source for the MCP-approval role list (Task #301) — the SAME
// tooling/mcp-gitlab/policy.cjs export step 6's wire_mcp_json() already uses
// to name .mcp.json's own server entries, read from the copy step 2 of THIS
// SAME run already vendored to the target's own
// .claude/tooling/mcp-gitlab/policy.cjs — never a second, hand-typed role
// list that could drift from it. A load failure here (missing file, throws,
// or an unusable export) is tracked separately from "not adopted yet" below
// — same ran/armed distinction #275 already drew for the host-discovery
// check, extended to this second, sibling check.
let MCP_APPROVAL_ROLES = null;
let mcpApprovalRolesLoadError = null;
try {
  const policy = require(path.join(targetDir, '.claude', 'tooling', 'mcp-gitlab', 'policy.cjs'));
  if (Array.isArray(policy.ROLES) && policy.ROLES.length > 0) {
    MCP_APPROVAL_ROLES = policy.ROLES;
  } else {
    mcpApprovalRolesLoadError = new Error('policy.cjs exports no usable ROLES list');
  }
} catch (e) {
  mcpApprovalRolesLoadError = e;
}

let original = null;
let originalParsed = null;
let data = {};
if (fs.existsSync(file)) {
  original = fs.readFileSync(file, 'utf8');
  try {
    data = JSON.parse(original);
    originalParsed = JSON.parse(original);
  } catch (e) {
    console.error('ERROR: ' + file + ' is not valid JSON, refusing to overwrite it: ' + e.message);
    process.exit(1);
  }
}
if (data === null || typeof data !== 'object' || Array.isArray(data)) {
  console.error('ERROR: ' + file + ' is not a JSON object, refusing to overwrite it');
  process.exit(1);
}
if (!data.hooks || typeof data.hooks !== 'object' || Array.isArray(data.hooks)) data.hooks = {};

// Snapshot the hooks section before the upserts below, so the final log
// line can say the truth: whether any hook entry actually changed, as
// opposed to only the notification keys further down (see the hooksChanged
// comparison at the bottom of this script).
const hooksBefore = JSON.stringify(data.hooks);

upsert(group(data.hooks, 'PreToolUse'), 'session-hygiene.cjs', PRE_TOOL_USE, 'Skill');
upsert(group(data.hooks, 'PreToolUse'), 'glab-identity.cjs', GLAB_IDENTITY, 'Bash|PowerShell');
upsert(group(data.hooks, 'PreToolUse'), 'bash-host-guard.cjs', BASH_HOST_GUARD, 'Bash');
upsert(group(data.hooks, 'PreToolUse'), 'commit-message-guard.cjs', COMMIT_MESSAGE_GUARD, 'Bash|PowerShell');
upsert(group(data.hooks, 'PreToolUse'), 'commit-identity-guard.cjs', COMMIT_IDENTITY_GUARD, 'Bash|PowerShell');
// worktree-isolation-guard.cjs was removed (#803): it unconditionally allowed since #465. Its wiring, shipped by
// earlier tags, is dropped on re-sync so no consumer keeps a hook that points at a file no longer vendored.
const worktreeIsolationGuardRemoved = removeMarker(group(data.hooks, 'PreToolUse'), 'worktree-isolation-guard.cjs');
upsert(group(data.hooks, 'PreToolUse'), 'git-bans-guard.cjs', GIT_BANS_GUARD, 'Bash|PowerShell');
upsert(group(data.hooks, 'PreToolUse'), 'vendored-file-write-fence.cjs', VENDORED_FILE_WRITE_FENCE, 'Write|Edit');
upsert(group(data.hooks, 'PreToolUse'), 'script-allowlist-guard.cjs', SCRIPT_ALLOWLIST_GUARD, 'Bash|PowerShell');
upsert(group(data.hooks, 'PreToolUse'), 'push-credential-guard.cjs', PUSH_CREDENTIAL_GUARD, 'Bash|PowerShell');
upsert(group(data.hooks, 'PreToolUse'), 'dispatch-guard.cjs', DISPATCH_GUARD, 'Agent');
upsert(group(data.hooks, 'SubagentStop'), 'subagent-token-journal.cjs', SUBAGENT_TOKEN_JOURNAL);
upsert(group(data.hooks, 'PostToolUse'), 'after-command-hints.cjs', AFTER_COMMAND_HINTS, 'Bash|PowerShell');
upsert(group(data.hooks, 'PostToolUseFailure'), 'after-command-hints.cjs', AFTER_COMMAND_HINTS, 'Bash|PowerShell');

// gitlab-fence.cjs: wired conditionally — see mcpJsonCommitted()'s own
// header comment for the full rationale. Armed (upserted, canonicalized
// exactly like every other hook entry) only when the target has adopted
// tooling/mcp-gitlab/ (a committed .mcp.json at its own git HEAD naming a
// determinable GitLab host — the SAME check gitlab-fence.cjs itself makes
// at runtime, see mcpJsonCommitted()'s header); otherwise any
// previously-wired entry is actively removed, so the property ("armed only
// where the replacement is present") holds on every re-vendor, not only on
// first adoption. gitlab-secrets-file-fence.cjs (#273) shares this exact
// condition and is armed/removed alongside gitlab-fence.cjs, on its own
// matcher ('Read|Write|Edit|Glob|Grep') and its own marker — see
// GITLAB_SECRETS_FILE_FENCE's own comment above for why it is a distinct
// upsert()/removeMarker() call rather than a second registration reusing
// gitlab-fence.cjs's marker.
const mcpJsonResult = mcpJsonCommitted(targetDir);
const armGitlabFence = mcpJsonResult.armed;
let gitlabFenceRemoved = false;
if (armGitlabFence) {
  upsert(group(data.hooks, 'PreToolUse'), 'gitlab-fence.cjs', GITLAB_FENCE, 'Bash|PowerShell');
  upsert(
    group(data.hooks, 'PreToolUse'),
    'gitlab-secrets-file-fence.cjs',
    GITLAB_SECRETS_FILE_FENCE,
    'Read|Write|Edit|Glob|Grep',
  );
} else {
  const fenceRemoved = removeMarker(group(data.hooks, 'PreToolUse'), 'gitlab-fence.cjs');
  const fileFenceRemoved = removeMarker(group(data.hooks, 'PreToolUse'), 'gitlab-secrets-file-fence.cjs');
  gitlabFenceRemoved = fenceRemoved || fileFenceRemoved;
}

/**
 * MCP server pre-approval (Task #301). Empirically verified — NOT derived
 * from documentation — that a dispatched sub-session's Claude Code process
 * skips the interactive ".mcp.json server: Pending approval" prompt for a
 * project-scoped server named in `enabledMcpjsonServers`, read from the
 * COMMITTED `.claude/settings.json` (the same file this function already
 * writes), PROVIDED this machine has separately, already granted this
 * project directory its own one-time WORKSPACE TRUST decision — a distinct,
 * unavoidably interactive, per-machine/per-directory prerequisite no file in
 * the repository can seed (see the printed note below, and #301's own
 * report for the rehearsal). `enableAllProjectMcpServers` (the blanket
 * flag) was verified to work identically once trust holds — the explicit
 * list is used anyway, per this project's own doctrine that nothing widens
 * silently: a future `.mcp.json` server this script does not yet know about
 * is never auto-approved by a stale blanket flag.
 *
 * Gated on the IDENTICAL armGitlabFence/mcpJsonResult condition the fence
 * hooks above use, for the identical reason stated in mcpJsonCommitted()'s
 * own header: approve exactly the servers a committed, determinable
 * `.mcp.json` actually names, armed/disarmed in lockstep with the fence
 * rather than as a second, separately-maintained condition that could drift
 * from it. Canonical names are `mcp-gitlab-<role>` for every role
 * `MCP_APPROVAL_ROLES` (loaded above, from the SAME policy.cjs export
 * wire_mcp_json() uses for the server names themselves) lists — merged,
 * never clobbered: any OTHER entry already in `enabledMcpjsonServers` (a
 * consumer's own, unrelated MCP server) survives every re-run untouched,
 * the same discipline as every other merge in this script.
 */
function upsertApprovalNames(arr, names) {
  let changed = false;
  for (const n of names) {
    if (!arr.includes(n)) {
      arr.push(n);
      changed = true;
    }
  }
  return changed;
}
function removeApprovalNames(arr, names) {
  const nameSet = new Set(names);
  const filtered = arr.filter((n) => !nameSet.has(n));
  return { filtered, changed: filtered.length !== arr.length };
}
const approvalRolesOk = MCP_APPROVAL_ROLES !== null;
// Only touched when the shared host-discovery check itself actually ran
// (mcpJsonResult.ran) — mirroring the fence's own "a check that failed to
// run is not the same as a real negative result" rule: on a failed run this
// function leaves enabledMcpjsonServers exactly as found, rather than
// guessing either direction.
let approvalArmed = false;
let approvalRemoved = false;
if (mcpJsonResult.ran && approvalRolesOk) {
  const canonicalNames = MCP_APPROVAL_ROLES.map((r) => 'mcp-gitlab-' + r);
  if (!Array.isArray(data.enabledMcpjsonServers)) data.enabledMcpjsonServers = [];
  if (armGitlabFence) {
    upsertApprovalNames(data.enabledMcpjsonServers, canonicalNames);
    approvalArmed = true;
  } else {
    const { filtered, changed } = removeApprovalNames(data.enabledMcpjsonServers, canonicalNames);
    data.enabledMcpjsonServers = filtered;
    approvalRemoved = changed;
  }
  // The roles of a layer deselected on this run (MCP-LROLE-9): the previous sync's vendored manifests named
  // them, the role set no longer does, and the server would refuse such a role at launch. Only names a
  // previous layer role owned are touched; every other entry stays.
  const prevRolesFile = process.argv[6] || '';
  const staleNames = (prevRolesFile && fs.existsSync(prevRolesFile) ? fs.readFileSync(prevRolesFile, 'utf8').split('\n').filter(Boolean) : [])
    .filter((r) => !MCP_APPROVAL_ROLES.includes(r))
    .map((r) => 'mcp-gitlab-' + r);
  const staleRemoved = removeApprovalNames(data.enabledMcpjsonServers, staleNames);
  if (staleRemoved.changed) {
    data.enabledMcpjsonServers = staleRemoved.filtered;
    console.log('MCP server pre-approval: layer no longer selected — removed ' + staleNames.filter((n) => !staleRemoved.filtered.includes(n)).join(', '));
  }
  // Prune a now-empty array entirely rather than leaving a stray
  // `"enabledMcpjsonServers": []` behind — same "nothing left, nothing to
  // see" discipline as removeMarker() pruning an empty hook group.
  if (data.enabledMcpjsonServers.length === 0) delete data.enabledMcpjsonServers;
}

// The retired Architect-core SessionStart entry (it printed the assembled core, and carried no matcher so it
// also re-fired after a compaction) is removed: the core now reaches the main session as the output style
// set below, so a surviving entry would print a payload file this release no longer vendors. Only the exact
// shipped commands match (see isRetiredArchitectHook); every OTHER SessionStart entry is untouched.
const retiredArchitectHookRemoved = removeRetiredArchitectHook(group(data.hooks, 'SessionStart'));

// docs-facts impact hook of the opt-in stack/docs layer: wired exactly when the layer's vendored
// hook file is present in the target (this run's copy step wrote it, or its stale-file removal
// pruned it), removed otherwise — so deselecting the layer un-wires it on the same run. A hook
// repointed by the project to another path is left untouched, like every hook above (upsert()).
const docsFactsHookVendored = fs.existsSync(path.join(targetDir, DOCS_FACTS_IMPACT_PREFIX + DOCS_FACTS_IMPACT_MARKER));
let docsFactsHookRemoved = false;
if (docsFactsHookVendored) {
  upsert(group(data.hooks, 'PostToolUse'), DOCS_FACTS_IMPACT_MARKER, DOCS_FACTS_IMPACT, 'Edit|Write|MultiEdit', DOCS_FACTS_IMPACT_PREFIX);
} else {
  // PostToolUse is never left empty by this: after-command-hints.cjs is always wired there above.
  docsFactsHookRemoved = removeMarker(group(data.hooks, 'PostToolUse'), DOCS_FACTS_IMPACT_MARKER);
}
if (docsFactsHookVendored) {
  console.log('docs-facts impact hook (stack/docs): wired as a PostToolUse hook on Edit|Write|MultiEdit');
} else if (docsFactsHookRemoved) {
  console.log('docs-facts impact hook (stack/docs): layer not selected — previously-wired entry removed');
}
// Write-boundary hooks of the roles a selected layer ships live in the frontmatter of the role's agent
// definition, never here (VEN-ROLE-8): a settings.json hook fires in every session. An entry an earlier
// version wrote for such a hook is removed, matched by the vendored hook path the previous sync's manifests
// declared (the previous-hooks file, optional); every other entry and key stays.
const prevRoleHooksFile = process.argv[5] || '';
const readLines = (f) => (f && fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
for (const prevPath of readLines(prevRoleHooksFile)) {
  if (removeMarker(group(data.hooks, 'PreToolUse'), prevPath)) {
    console.log('layer role hook: removed the settings.json PreToolUse entry of ' + prevPath + ' (it now lives in the role agent definition)');
  }
}
upsert(group(data.hooks, 'SessionStart'), 'version-check.cjs', VERSION_CHECK, 'startup');
upsert(group(data.hooks, 'SessionStart'), 'parked-tasks.cjs', PARKED_TASKS, 'startup|clear');
upsert(group(data.hooks, 'UserPromptSubmit'), 'session-name.cjs', SESSION_NAME);
const hooksChanged = JSON.stringify(data.hooks) !== hooksBefore;

// subagentStatusLine is retired, never added or set (VEN-ROW-10). The key is removed only when its command is
// exactly the shipped one. Any other command is the project's own, a wrapper around that script or a repointed
// path (Task #405) included: it stays, and is reported when it names the script, which is not shipped
// (VEN-ROW-11).
const statusLineCommand =
  data.subagentStatusLine && typeof data.subagentStatusLine === 'object' && typeof data.subagentStatusLine.command === 'string'
    ? data.subagentStatusLine.command
    : '';
const statusLineRemoved = statusLineCommand === RETIRED_STATUS_LINE_COMMAND;
if (statusLineRemoved) {
  delete data.subagentStatusLine;
} else if (statusLineCommand.includes(RETIRED_STATUS_LINE_SCRIPT)) {
  console.log(
    'hook wiring: subagentStatusLine in .claude/settings.json kept: it names ' + RETIRED_STATUS_LINE_SCRIPT +
      ', a script that is not shipped',
  );
}

// Task #405: printed unconditionally, even on the value-unchanged early exit
// a few lines below — a consumer whose settings.json is fully repointed and
// stays that way run after run should still see confirmation this run
// respected it, not just the first run that discovered it.
if (nonCanonicalHooksLeftUntouched.length > 0) {
  console.log(
    'hook wiring: left untouched (already wired to a non-canonical path — a deliberate ' +
      'project decision): ' +
      nonCanonicalHooksLeftUntouched.join(', '),
  );
}

// Claude Code notification keys: set to true only when the key is absent —
// an existing value (including an explicit `false`) is the consumer's own
// choice and must survive the merge untouched, same non-clobbering contract
// as the rest of this function.
const NOTIF_DEFAULTS = {
  agentPushNotifEnabled: true,
  inputNeededNotifEnabled: true,
};
const notifAdded = [];
for (const key of Object.keys(NOTIF_DEFAULTS)) {
  if (!(key in data)) {
    data[key] = NOTIF_DEFAULTS[key];
    notifAdded.push(key);
  }
}

// Default interactive model: same absent-key-only contract as the
// notification keys above — set only when the consumer's settings.json
// carries no "model" key at all, so an explicit consumer value (including a
// deliberate non-opus choice) survives a re-vendor untouched.
const MODEL_DEFAULT = { model: 'opus' };
const modelAdded = [];
for (const key of Object.keys(MODEL_DEFAULT)) {
  if (!(key in data)) {
    data[key] = MODEL_DEFAULT[key];
    modelAdded.push(key);
  }
}

// Output style: the Architect core is delivered as the output style "architect" (vendored to
// .claude/output-styles/architect.md), selected by this key. Same absent-key-only contract as the model and
// notification keys — an existing value is the consumer's own choice and is NEVER overwritten. Only one output
// style can be active in a session, so a different value means the Architect core is not active here; that
// is reported loudly at the very end of the run (noteFile), not buried among the wiring lines.
let outputStyleAdded = false;
let outputStyleConflict = null;
if (!('outputStyle' in data)) {
  data.outputStyle = ARCHITECT_OUTPUT_STYLE;
  outputStyleAdded = true;
} else if (data.outputStyle !== ARCHITECT_OUTPUT_STYLE) {
  outputStyleConflict = data.outputStyle;
}
if (outputStyleConflict !== null && noteFile) {
  fs.writeFileSync(
    noteFile,
    [
      'WARNING: the Architect core is NOT active in this project.',
      '  .claude/settings.json sets "outputStyle": ' + JSON.stringify(outputStyleConflict) + '. Claude Code runs exactly one output style',
      '  per session, and agent-core delivers the Architect contract as the output style "' + ARCHITECT_OUTPUT_STYLE + '"',
      '  (.claude/output-styles/' + ARCHITECT_OUTPUT_STYLE + '.md), so it cannot run alongside yours. Your value was left untouched.',
      '  Choose one:',
      '  1. Switch: set "outputStyle": "' + ARCHITECT_OUTPUT_STYLE + '" in .claude/settings.json (your own style then stops being active).',
      '  2. Keep your own style: create a project-owned output style (e.g. .claude/output-styles/<your-name>.md, with',
      '     keep-coding-instructions: true) holding your style text followed by the body of',
      '     .claude/output-styles/' + ARCHITECT_OUTPUT_STYLE + '.md, and keep "outputStyle" pointing at it. Re-copy that body after a sync',
      '     that changes it. Until you choose, the main session runs WITHOUT the Architect contract.',
      '',
    ].join('\n'),
  );
}

// gitlab-fence arm/skip/disarm/failed-check is reported unconditionally,
// even when nothing else in settings.json changed (the early exit right
// below) — a consumer must always be able to tell whether the fence is
// armed and why, not only on the run that first flips the decision. Covers
// BOTH hooks — gitlab-fence.cjs (Bash) and gitlab-secrets-file-fence.cjs
// (#273, Read/Write/Edit/Glob/Grep) — since they share the identical arming
// condition and are always upserted/removed together above. Four DISTINCT
// lines, not three (Task #275): "the check ran and found nothing to arm on"
// (NOT wired / DISARMED) must never share wording with "the check could not
// run at all" (ARMING CHECK FAILED) — printing the same line for both is
// exactly the defect #275 exists to close, because the second case is a
// security-relevant check silently failing open while looking like an
// ordinary, expected negative result.
//
// Wording alone is not enough (Task #275 rework r1): the ARMING CHECK FAILED
// branch below also sets `process.exitCode = 1` — deliberately NOT
// `process.exit(1)`, so every diagnostic line still printed after this point
// and the settings.json write further down (the vendoring itself succeeded
// and must not be half-applied) both still happen; only the PROCESS's final
// exit status changes. Because wire_settings_json() calls `node "$merge_js"
// ...` as a bare statement and bootstrap.sh runs under `set -euo pipefail`,
// that non-zero exit status immediately stops the REST of bootstrap.sh too
// (AGENTS.md/project_params.md never get seeded, the run visibly fails)
// instead of the loud ARMING CHECK FAILED line being one of dozens on stdout
// that nothing forces anyone to read. The other three outcomes — ARMED, NOT
// wired, DISARMED — are all `mcpJsonResult.ran === true`: a check that ran
// and genuinely found (or lost) a determinable host is an ordinary result,
// not a failure, and MUST keep exiting 0 — a consumer that has simply not
// adopted tooling/mcp-gitlab/ yet must never see its CI go red over that.
if (armGitlabFence) {
  console.log(
    'gitlab-fence hooks (gitlab-fence.cjs + gitlab-secrets-file-fence.cjs): ARMED — a determinable ' +
      'GitLab host was found in the committed .mcp.json at ' +
      targetDir,
  );
} else if (!mcpJsonResult.ran) {
  console.log(
    'gitlab-fence hooks (gitlab-fence.cjs + gitlab-secrets-file-fence.cjs): ARMING CHECK FAILED — the ' +
      'check itself could not run for ' +
      targetDir +
      ' (' +
      mcpJsonResult.reason +
      '). This is NOT the same as "no determinable host" — do not read it as "not adopted", and do not ' +
      're-run expecting adoption instructions to fix it. Investigate the underlying error' +
      (gitlabFenceRemoved ? '; a previously-wired entry was removed in the meantime' : '') +
      '.',
  );
  // Non-zero PROCESS exit status, not an early return: settings.json is
  // still written below (the rest of this run's vendoring is real and must
  // land), but bootstrap.sh itself must not report success over a check
  // that could not run — see the comment above this if/else chain.
  process.exitCode = 1;
} else if (gitlabFenceRemoved) {
  console.log(
    'gitlab-fence hooks (gitlab-fence.cjs + gitlab-secrets-file-fence.cjs): DISARMED — no determinable ' +
      'GitLab host in a committed .mcp.json at ' +
      targetDir +
      '; a previously-wired entry was removed. Adopt tooling/mcp-gitlab/ (see MCP-REG-2..3) and re-run to arm it.',
  );
} else {
  console.log(
    'gitlab-fence hooks (gitlab-fence.cjs + gitlab-secrets-file-fence.cjs): NOT wired — no determinable ' +
      'GitLab host in a committed .mcp.json at ' +
      targetDir +
      '. Adopt tooling/mcp-gitlab/ (see MCP-REG-2..3) and re-run to arm it.',
  );
}

// MCP server pre-approval reporting (Task #301) — same four-outcome shape as
// the gitlab-fence block above, on the shared mcpJsonResult/armGitlabFence
// condition, plus its own distinct ARMING CHECK FAILED for a policy.cjs load
// failure specifically (mcpJsonResult.ran can be true while
// MCP_APPROVAL_ROLES is still null). See MCP-REG-12..14 for
// the operator-facing setup step this note is a pointer to, and
// field-notes.md's own MCP-approval section for the symptom this exists to
// short-circuit.
if (!mcpJsonResult.ran) {
  console.log(
    'MCP server pre-approval (.claude/settings.json enabledMcpjsonServers): ARMING CHECK FAILED — the ' +
      'shared host-discovery check could not run; see the gitlab-fence ARMING CHECK FAILED line above for ' +
      'the reason. Left untouched.',
  );
  process.exitCode = 1;
} else if (!approvalRolesOk) {
  console.log(
    'MCP server pre-approval (.claude/settings.json enabledMcpjsonServers): ARMING CHECK FAILED — ' +
      '.claude/tooling/mcp-gitlab/policy.cjs could not be loaded from ' +
      targetDir +
      (mcpApprovalRolesLoadError ? ': ' + mcpApprovalRolesLoadError.message : '') +
      '. Left untouched — investigate the underlying error, do not re-run expecting adoption ' +
      'instructions to fix it.',
  );
  process.exitCode = 1;
} else if (approvalArmed) {
  console.log(
    'MCP server pre-approval (.claude/settings.json enabledMcpjsonServers): ARMED — ' +
      MCP_APPROVAL_ROLES.length +
      ' mcp-gitlab-<role> server name(s) listed. This alone is NOT enough: this machine must ALSO have ' +
      'already granted this project directory its own one-time workspace-trust decision (run `claude` ' +
      'interactively here at least once and accept its trust prompt) before a dispatched sub-session can ' +
      'actually reach these tools — see MCP-REG-12..14.',
  );
} else if (approvalRemoved) {
  console.log(
    'MCP server pre-approval (.claude/settings.json enabledMcpjsonServers): DISARMED — no determinable ' +
      'GitLab host in a committed .mcp.json at ' +
      targetDir +
      '; previously-listed mcp-gitlab-<role> entries were removed.',
  );
} else {
  console.log(
    'MCP server pre-approval (.claude/settings.json enabledMcpjsonServers): NOT wired — no determinable ' +
      'GitLab host in a committed .mcp.json at ' +
      targetDir +
      '. Adopt tooling/mcp-gitlab/ (see MCP-REG-2..3) and re-run to wire it.',
  );
}

// Reported on every run, including the value-unchanged early exit below, like the fence lines above.
if (worktreeIsolationGuardRemoved) {
  console.log('hook wiring: removed the PreToolUse entry of worktree-isolation-guard.cjs — the hook is no longer shipped (it only ever allowed)');
}
if (retiredArchitectHookRemoved) {
  console.log(
    'hook wiring: removed the SessionStart entry that printed the Architect core — it is now the output ' +
      'style "' + ARCHITECT_OUTPUT_STYLE + '" (settings.json "outputStyle")',
  );
}

// Deep-value equality, not JSON.stringify(data, null, 2) === original text.
// A hand-formatted .claude/settings.json (different indentation, different
// key order, but every value identical) never matches JSON.stringify's own
// two-space/insertion-order formatting byte-for-byte, even when nothing this
// function upserts actually changed. Comparing by TEXT would therefore
// "update" the file — reformatting it, printing "updated", and leaving a
// spurious diff behind — on every single idempotent re-run, exactly the
// defect #290 already fixed for .mcp.json's own merge. Comparing by VALUE
// means a run that changes nothing really writes nothing, and a consumer's
// own formatting survives untouched for as long as nothing about the actual
// content needs to change.
//
// Task #303 rework round 1: this used to be a second, byte-identical copy of
// wire_mcp_json()'s own deepEqual(), kept separate on the claim that each
// merge step runs as its own standalone `node` process spawned from its own
// heredoc-embedded script, with no shared module file between them to
// require() instead. That claim did not hold: THIS SAME script already
// requires a target-vendored `.claude/tooling/...` module from `targetDir`
// a few lines above (`discoverGitlabHostResult`, `MCP_APPROVAL_ROLES`) for
// exactly this cross-process-sharing problem — see mcpJsonCommitted()'s own
// header comment. `deepEqual()` is now `tooling/deep-equal.cjs`, required
// unconditionally (no ran/armed gate) from both merge steps: unlike the
// OPTIONAL `tooling/mcp-gitlab/` adoption those two loads gate on, `tooling`
// itself is always the effective layer set for every `bootstrap.sh` run —
// `LAYERS_EFFECTIVE="core,tooling"` is set near the top of this script and
// is NOT conditional on `--layers`, so this file is always present in the
// target by the time either merge step runs. Do not make this load
// conditional on `--layers` for that reason.
//
// Task #303 rework round 2: two changes, not one. (a) Wrapped in a
// try/catch that still exits non-zero on failure — a missing
// `deep-equal.cjs` stays a fatal condition (a genuine defect per the
// paragraph above, not an ordinary negative result) — but now names the
// expected path and what to do about it, instead of leaving Node's own raw
// `MODULE_NOT_FOUND` stack trace to stand for the error un-glossed; same
// "the check could not run at all" discipline #275 already established for
// the ARMING CHECK FAILED lines just above, applied to this load too.
// (b) MOVED here, to immediately before this require's first actual use,
// out from beside the OTHER `targetDir`-vendored loads
// (`discoverGitlabHostResult`, `MCP_APPROVAL_ROLES`) near the top of this
// script. Both of those loads are wrapped in their OWN try/catch precisely
// so a load failure degrades to a reported ARMING CHECK FAILED line further
// down, never a crash — and a synthetic relative `targetDir` (this file's
// own defense-in-depth reproduction of #275, `require()` treating a
// bare-looking specifier as a module name regardless of what actually sits
// on disk) makes EVERY `targetDir`-vendored require fail the identical way,
// deep-equal.cjs included. Left at the top, this require's own fatal exit
// fired first and pre-empted those two ARMING CHECK FAILED lines entirely,
// masking a failure mode this script already goes out of its way to report
// distinctly. Requiring it only here — after every other diagnostic this
// run can still produce has already been computed and printed — lets that
// established behaviour stand, and confines this require's own fatal exit
// to the one place it is actually needed: computing whether anything
// changed, immediately before the write decision that needs the answer.
let deepEqual;
try {
  deepEqual = require(path.join(targetDir, '.claude', 'tooling', 'deep-equal.cjs'));
} catch (e) {
  console.error(
    'ERROR: could not load .claude/tooling/deep-equal.cjs from ' +
      targetDir +
      ' (' +
      e.message +
      '). The tooling layer did not land in this target — re-run bootstrap.sh to restore it.',
  );
  process.exit(1);
}

const out = JSON.stringify(data, null, 2) + '\n';
// Task #303 — compared by VALUE (deepEqual against originalParsed), not by
// TEXT (out === original): a hand-formatted-but-equivalent settings.json
// must report unchanged and stay byte-identical to what the consumer wrote,
// the same property #290 already proved for .mcp.json's own merge above.
// originalParsed is null when the file did not exist yet (nothing to be
// equal to — always write in that case) or, unreachably here, when it
// failed to parse (that case already exited above).
if (originalParsed !== null && deepEqual(data, originalParsed)) {
  console.log('hook wiring: .claude/settings.json already up to date (unchanged)');
  // NOT a bare process.exit(0): settings.json being value-identical to
  // before is orthogonal to whether the arming check above could even run
  // (Task #275 rework r1) — an unconditional exit(0) here would silently
  // swallow the process.exitCode = 1 already set in the ARMING CHECK FAILED
  // branch whenever a re-run happens to need no other settings.json change.
  process.exit(process.exitCode || 0);
}
fs.writeFileSync(file, out);
if (original === null) {
  console.log('hook wiring: .claude/settings.json created with the agent-core hook entries');
} else if (hooksChanged) {
  console.log('hook wiring: .claude/settings.json updated with the agent-core hook entries');
} else {
  // Something in the file changed by VALUE (the deepEqual check above), but
  // not the hooks section — e.g. only the notification keys were added
  // below, or the file was merely reformatted onto the canonical layout.
  // Saying "updated with the agent-core hook entries" here would be false.
  console.log('hook wiring: .claude/settings.json hook entries already up to date');
}
if (statusLineRemoved) {
  console.log('hook wiring: subagentStatusLine removed from .claude/settings.json (the row is now the agent-row mod)');
}
if (notifAdded.length > 0) {
  console.log('notification defaults: set ' + notifAdded.join(', ') + ' to true (key was absent)');
}
if (modelAdded.length > 0) {
  console.log('model default: set ' + modelAdded.join(', ') + ' to "opus" (key was absent)');
}
if (outputStyleAdded) {
  console.log(
    'output style: set "outputStyle" to "' + ARCHITECT_OUTPUT_STYLE + '" (key was absent) — the Architect core is the main session\'s system prompt',
  );
}
NODE_EOF
  : > "$TMP_FILES.stylenote"
  node "$merge_js" "$settings_abs" "$TARGET" "$TMP_FILES.stylenote" "$ROLE_PREV_HOOKS" "$ROLE_PREV_ROLES"
  rm -f "$merge_js"
}

journaled .gitlab-ci.yml wire_gitlab_ci
journaled .gitattributes wire_gitattributes
journaled .gitignore wire_gitignore
journaled .claude/settings.json wire_settings_json

# ---------------------------------------------------------------------------
# Step 5 — seed the project-owned halves of the vendored seams.
#
# .claude/workflow.md, the `stack/modules` layer's role files and every
# .claude/skills/<role>/SKILL.md (all vendored above) carry the portable
# methodology, the portable module lifecycle (only when that layer is
# selected) and each role's portable
# behavior contract; the files seeded here carry what is true only about THIS
# project — its deviations, its coordinates, and each role's project-specific
# instances. They are created from the templates just vendored to
# .claude/templates/, with the VENDORED header stripped: the seeded copy is
# the consumer's own file, and a "do not edit here" banner on it would say the
# exact opposite of what it is for.
#
# The never-overwrite rule is the whole contract of this step. A consumer's
# filled-in tracker id, agent identities and recorded deviations are
# irreplaceable by anything this script knows, so an existing file is reported
# and left byte-for-byte alone — which also keeps a re-sync at the same tag a
# no-op here, like everywhere else in this script.
#
# MIGRATION, one-time, for a consumer synced before the module lifecycle
# became the opt-in `stack/modules` layer: the vendored
# .claude/module-lifecycle.md is pruned as a stale vendored file, so the
# `@module-lifecycle.md` import in the consumer's own AGENTS.md dangles and
# the module rules silently stop reaching any role. The module-lifecycle state
# check at the very end of this script (warn_modules_layer_state) reports
# both halves loudly; nothing here edits the consumer's AGENTS.md.
# ---------------------------------------------------------------------------
#
# The third argument is the tail of the "seeded" message for THIS function's
# destinations. They carry genuinely different obligations — one ships as a
# blank to answer, the others ship already answered — and a single
# "fill it in" for all of them would demand work on files that need none,
# while blurring which one a role actually HALTs on. Three other project-owned
# surfaces below have their own, purpose-built functions instead of reusing
# this one: seed_agents_md() and seed_role_project_patterns() because their
# strip shape differs (each also has to remove a fill-in preamble this
# function knows nothing about), and seed_claude_md() because it has no
# template to seed FROM at all.
seed_project_file() {
  local template_rel="$1" dest_rel="$2" advice="$3"
  local template_abs="$TARGET/$template_rel" dest_abs="$TARGET/$dest_rel"

  # No template on disk means the layer carrying it was not selected (or the
  # pinned tag predates it) — nothing to seed from, and not an error.
  [ -f "$template_abs" ] || return 0

  if [ -e "$dest_abs" ]; then
    echo "project file: $dest_rel already exists — left untouched"
    return 0
  fi

  # Drop the VENDORED header line the copy step stamped onto the template —
  # either comment form header_for() can have stamped it with: the
  # `<!-- ... -->` HTML-comment form every *.md seam file gets, or the
  # `# ...` form a file with its own `#`-comment convention (currently only
  # `.worktreeinclude`, Task #400) gets instead. Since Task #621,
  # header_for() no longer stamps ANY header on a `.json` template — it now
  # returns the same empty string it already returned for `.txt` — so this
  # strip is a no-op for `.claude/templates/mcp-gitlab-config.json` on a
  # freshly-vendored copy of this script; it stays load-bearing only for a
  # consumer whose own vendored `bootstrap.sh` still predates that fix and
  # therefore still stamps the header this awk line removes. A file with
  # genuinely no comment syntax of its own and no header ever stamped on it
  # simply matches neither pattern below and passes through untouched.
  awk 'NR == 1 && ($0 ~ /^<!-- VENDORED from agent-core@/ || $0 ~ /^# VENDORED from agent-core@/) { next } { print }' \
    "$template_abs" > "$dest_abs"
  echo "project file: $dest_rel seeded from $template_rel — $advice"
}

journaled ".claude/workflow_overrides.md" seed_project_file ".claude/templates/workflow_overrides.md" ".claude/workflow_overrides.md" \
  'ships filled with "no deviations" — edit it only where this project genuinely differs'
journaled ".claude/project_params.md" seed_project_file ".claude/templates/project_params.md" ".claude/project_params.md" \
  'OPEN IT AND FILL IT IN (a role HALTs on a value still in <...> form)'
# The module-lifecycle override file ships inside the opt-in `stack/modules`
# layer, so it is seeded only when that layer is selected: without the layer
# the template is not on disk and seed_project_file() returns without a word.
journaled ".claude/module-lifecycle_overrides.md" seed_project_file ".claude/stack/modules/templates/module-lifecycle_overrides.md" ".claude/module-lifecycle_overrides.md" \
  'ships filled with "no deviations" — edit it only where this project genuinely differs from the modules layer'
# The docs layer's project config ships inside the opt-in `stack/docs` layer, so it is seeded only
# when that layer is selected (no template on disk otherwise). It carries the contract's own
# defaults and is project-owned from the first run: never overwritten, never listed in the drift
# manifest. The layer's CI job is blocking from the first pipeline, so set `testPaths` and
# migrate `docs/` in the same merge request.
journaled ".claude/docs-facts.json" seed_project_file ".claude/stack/docs/templates/docs-facts.json" ".claude/docs-facts.json" \
  'seeded with the contract defaults — set testPaths for this project, and migrate docs/ (docs-facts.cjs init) in the same merge request: the docs-facts-check CI job is blocking from the first pipeline. Also set roles["tech-writer"].email in .claude/mcp-gitlab-config.json (the Tech-Writer commit email from project_params.md): the merge gate refuses a fact-file commit without it'
# .claude/mcp-gitlab-config.json (Task #565, mandatory since Task #578) —
# policy.cjs's own PROJECT_CONFIG_SCHEMA/loadProjectConfig, wired at server
# startup by context.cjs's loadAndCacheProjectConfig(). Ships blank (every
# value in `<...>` placeholder form). Until Task #621, header_for()'s DEFAULT
# case stamped every vendored file it did not special-case (JSON included,
# same as the two `schemas/*.json` files this repository already vendors)
# with the `<!-- VENDORED ... -->` HTML-comment line, making every `.json`
# file this repo ships land in a consumer as invalid JSON (Issue #619) —
# seed_project_file()'s own header-strip logic stripped that line back off
# on seeding, leaving a clean, parseable JSON file behind ONLY for the one
# template this function seeds through; the other three `.json` files this
# repository vendors landed in `.claude/` itself already broken, with no
# seeding step to repair them. Since Task #621, header_for() returns an
# empty string for `.json` instead — the same no-stamp contract `.txt`
# already had — so the template this call seeds from is byte-identical to
# its source and the strip above is now a no-op for it; the strip stays
# only for a consumer whose own vendored `bootstrap.sh` still predates that
# fix. Since Task #578, step 6 below wires MCP_GITLAB_PROJECT_CONFIG onto every
# `.mcp.json` server entry UNCONDITIONALLY, defaulting to this exact path —
# so a still-blank, unfilled seed is no longer inert: the very next server
# startup fails loudly at the first `<...>` placeholder it reads
# (policy.cjs's validateProjectConfig, a type/shape mismatch), naming the
# offending field. Fill it in BEFORE that next startup, never after.
journaled ".claude/mcp-gitlab-config.json" seed_project_file ".claude/templates/mcp-gitlab-config.json" ".claude/mcp-gitlab-config.json" \
  'ships blank (every value in <...> placeholder form) — FILL IT IN NOW: bootstrap.sh wires MCP_GITLAB_PROJECT_CONFIG onto every .mcp.json entry unconditionally (agent-core Task #578), so a server started against this still-blank file refuses to start until every placeholder is replaced'
# .worktreeinclude (root, not under .claude/ — Task #400): a worktree gets no
# git-ignored files from `git worktree add` (tracked content only), so a role
# dispatched into one silently loses .claude/agent_config.md and falls back to
# English (workflow.md §11) unless this file tells the harness to copy it in.
# Seeded once, never a managed block: which git-ignored files a project keeps
# is project-owned data it edits over time, not vendored-tree metadata this
# script needs to keep resynced — unlike wire_gitattributes()'s continuously
# regenerated block, which this is deliberately NOT.
journaled ".worktreeinclude" seed_project_file ".claude/templates/.worktreeinclude" ".worktreeinclude" \
  'ships listing .claude/agent_config.md -- add any other git-ignored project file this consumer keeps; never .claude/secrets/ -- see the seeded file own header comment for why'

# <target>/.claude/AGENTS.md is seeded from its own template, same
# never-overwrite contract as seed_project_file() above, but it needs its own
# function because — unlike the three seam files, which ship either already
# answered or as a blank to fill and need only the VENDORED header dropped —
# core/templates/AGENTS.md ALSO carries a fill-in PREAMBLE (a "how to use this
# template" block, ending in a standalone `---` line, above the actual
# `# <project> Guidelines` contract) that is filling instructions, not
# content: the template's own words say so ("Delete this preamble in your
# copy. From `# <project> Guidelines` down is the file the agents read every
# session"). This mirrors seed_role_project_patterns()'s preamble strip below,
# but the boundary shape differs (a standalone `---` line here, vs. the first
# `##` heading after the H1 there), so it is not the same awk pass.
seed_agents_md() {
  local template_rel=".claude/templates/AGENTS.md"
  local dest_rel=".claude/AGENTS.md"
  local template_abs="$TARGET/$template_rel" dest_abs="$TARGET/$dest_rel"

  # No template on disk means the layer carrying it was not selected (or the
  # pinned tag predates it) — nothing to seed from, and not an error.
  [ -f "$template_abs" ] || return 0

  if [ -e "$dest_abs" ]; then
    echo "project file: $dest_rel already exists — left untouched"
    return 0
  fi

  # Same defensive shape as seed_role_project_patterns()'s H1+## guard below:
  # if the template never reaches a standalone '---' line, the derivation has no
  # boundary to cut at and would silently drop the entire file, seeding a
  # 0-byte AGENTS.md that the never-overwrite rule then locks in place for
  # good. Skip with a warning instead — seedable again on the next run, once
  # the template is fixed.
  if ! grep -qx -- '---' "$template_abs"; then
    echo "WARNING: $template_rel has no standalone '---' preamble boundary — not seeded (no body to copy)" >&2
    return 0
  fi

  # Drop the VENDORED header line (as seed_project_file() does), then drop
  # every line up to and including the FIRST standalone '---' line — the
  # template's own fill-in preamble — plus the blank line(s) immediately
  # after it, so the seeded file starts with its actual first line of
  # content (`# <project> Guidelines`) rather than a leading blank line.
  # Everything from there on is copied verbatim, unconditionally. The rule is
  # one function in tooling/layer-roles.cjs (seededAgentsMd), run from the
  # pinned tag, because scripts/check-core-budget.cjs measures exactly the
  # same text (SCR-3): a second copy of the boundary rule could drift from it.
  local lr_js
  lr_js="$(mktemp)"
  # bootstrap.sh always runs from a clone of the tag it vendors, so the module is there; a missing one is a
  # broken source, refused like the other layer-roles.cjs readers above, before anything is written for it.
  if ! git -C "$SOURCE_REPO" show "$TAG:tooling/layer-roles.cjs" > "$lr_js" 2>/dev/null; then
    rm -f "$lr_js"
    echo "ERROR: tooling/layer-roles.cjs is missing at tag $TAG — cannot seed $dest_rel" >&2
    exit 1
  fi
  if ! node "$lr_js" seeded-agents-md --file "$template_abs" > "$dest_abs"; then
    rm -f "$lr_js" "$dest_abs"
    echo "ERROR: could not derive the seeded part of $template_rel" >&2
    exit 1
  fi
  rm -f "$lr_js"
  echo "project file: $dest_rel seeded from $template_rel — answer Part 2 §1 (domain, stack); nothing else can write that for you"
}
journaled .claude/AGENTS.md seed_agents_md

# <target>/CLAUDE.md is the root file Claude Code actually reads at session
# start; nothing else loads .claude/AGENTS.md on its own. There is no template
# for it (it is two fixed lines, not a fill-in skeleton), so it is written
# directly rather than through seed_project_file(). Same never-overwrite
# contract as every other seeded destination: merging an import line into a
# consumer's PRE-EXISTING memory file is that consumer's own call, never this
# script's — so an existing CLAUDE.md is left byte-for-byte alone and the
# script only reminds the human to add the import by hand.
seed_claude_md() {
  local dest_abs="$TARGET/CLAUDE.md"
  local project_name

  if [ -e "$dest_abs" ]; then
    echo "project file: CLAUDE.md already exists — left untouched; add \"@.claude/AGENTS.md\" to it by hand if it does not already import .claude/AGENTS.md"
    return 0
  fi

  # The heading names the target directory itself rather than shipping a
  # placeholder. TARGET is already canonicalized to an absolute path up top
  # (Task #275), so a literal "." or a trailing-slash --target can no longer
  # leak into it here either — this used to run its own local `$(cd "$TARGET"
  # && pwd)` to guard against exactly that; the import line below is the
  # load-bearing part regardless of the heading text.
  project_name="$(basename "$TARGET")"

  {
    printf '# %s — Project Memory\n' "$project_name"
    printf '@.claude/AGENTS.md\n'
  } > "$dest_abs"
  echo "project file: CLAUDE.md seeded — the two-line import that loads .claude/AGENTS.md into every session"
}
journaled CLAUDE.md seed_claude_md

# Each role's project_patterns.md is the last project-owned surface seeded
# here, alongside the three seam files and the AGENTS.md/CLAUDE.md pair above
# — same never-overwrite contract (an existing file is reported and left
# byte-for-byte alone), same "outside instructions.yml" placement, same
# silent skip when the source template is absent (a layer not selected, or a
# tag that predates it). It gets its OWN function rather than reusing
# seed_project_file() because the strip shape
# genuinely differs: the seam files above need only the VENDORED header
# removed (two ship already answered, project_params.md ships as a blank to
# fill), while every core/templates/project_patterns/ template additionally
# carries a fill-in PREAMBLE (a "how to use this template" paragraph block
# between its H1 and its first `##` heading) that `SKILL.md`'s "Project
# Patterns" section already tells a human to delete by hand before filling
# the file in — seeding removes that manual step instead of inventing a
# second, incompatible seeding contract.
seed_role_project_patterns() {
  local role="$1"
  local template_rel=".claude/templates/project_patterns/$role.md"
  local dest_rel=".claude/skills/$role/project_patterns.md"
  local template_abs="$TARGET/$template_rel" dest_abs="$TARGET/$dest_rel"

  # No template on disk means the layer carrying it (or this specific file, at
  # an older pinned tag) was not vendored — nothing to seed from, same
  # not-an-error stance as seed_project_file() above.
  [ -f "$template_abs" ] || return 0

  if [ -e "$dest_abs" ]; then
    echo "project file: $dest_rel already exists — left untouched"
    return 0
  fi

  # The awk pass below has no body to fall back on if the template doesn't
  # have the expected H1 + "##" shape: no H1 at all means its
  # `!title_seen { next }` rule drops every line and writes a 0-byte file; an
  # H1 with no "##" section leaves only the title and a blank line. Either
  # way the result is empty enough to trip a role's own "absent or empty"
  # HALT, and the never-overwrite rule above then locks that empty file in
  # place — a re-run reports "already exists" forever, it can't self-heal.
  # Catch the malformed shape before running awk, so the honest outcome is no
  # file at all (seedable on the next run) instead of a silently broken one.
  if ! grep -q '^# ' "$template_abs" || ! grep -q '^## ' "$template_abs"; then
    echo "WARNING: $template_rel has no H1 + '##' section — not seeded (no body to copy)" >&2
    return 0
  fi

  mkdir -p "$(dirname "$dest_abs")"

  # Single pass: drop the VENDORED header line (as seed_project_file() does),
  # then drop the " (TEMPLATE)" suffix from the H1 title line — the seeded
  # copy is the consumer's own file, and a title still claiming TEMPLATE would
  # misdescribe it once filled in — then drop every preamble line between that
  # H1 and the first `##` heading. Everything from the first `##` onward is
  # copied verbatim: that boundary is the shared shape audited across all
  # seven core/templates/project_patterns/ files, not a per-role guess (the
  # grep guard above is what keeps that boundary safe on an unaudited shape).
  awk '
    NR == 1 && /^<!-- VENDORED from agent-core@/ { next }
    !title_seen && /^# / {
      line = $0
      sub(/ \(TEMPLATE\)$/, "", line)
      print line
      print ""
      title_seen = 1
      next
    }
    !title_seen { next }
    title_seen && !heading_seen {
      if ($0 ~ /^##/) { heading_seen = 1 } else { next }
    }
    { print }
  ' "$template_abs" > "$dest_abs"
  echo "project file: $dest_rel seeded from $template_rel — answer what it asks (fill every <...> placeholder, or take one of the two whole-file stock answers named in the preamble of $template_rel)"
}

# The role set is derived from what is already on disk — every vendored
# .claude/skills/<role>/SKILL.md — rather than hardcoded, so an eighth role
# added to core/skills/ (and core/templates/project_patterns/) is seeded here
# without a second, unrelated edit to this loop. In bash without nullglob an
# unmatched pattern expands to itself; the guard clause above
# (`[ -f "$template_abs" ] || return 0`) is what makes that harmless here.
for skill_md in "$TARGET"/.claude/skills/*/SKILL.md; do
  ROLE="$(basename "$(dirname "$skill_md")")"
  journaled ".claude/skills/$ROLE/project_patterns.md" seed_role_project_patterns "$ROLE"
done

# ---------------------------------------------------------------------------
# Step 6 — generate/merge <target>/.mcp.json from the target's own GitLab
# coordinates (Task #290).
#
# Runs LAST, after step 5's seeding, deliberately: on a genuinely first run
# <target>/.claude/project_params.md did not exist before this same process
# started — step 5, moments earlier in this same run, is what created it, and
# it seeds a BLANK (all `<...>` placeholders), never a filled one. Reading it
# here, after it exists on disk but before anything has had a chance to fill
# it in, is what makes the "skip, and say exactly why" branch below reachable
# on that very first run rather than a theoretical case nobody hits.
#
# Coordinate resolution — flags win, project_params.md §1 is the fallback,
# "no determinable coordinates" is a legitimate, non-fatal outcome:
#   1. --mcp-host + --mcp-project-id, when both were given (enforced as a pair
#      in the preflight above).
#   2. Otherwise, <target>/.claude/project_params.md §1's "GitLab host" and
#      "Numeric project id" table rows — read back with the same plain-text
#      table-row extraction pattern used nowhere else in this script (the seam
#      files are opaque, never-parsed blobs everywhere else bootstrap.sh
#      touches them; this is the one place that reads a VALUE out of one,
#      because generating .mcp.json has no other honest source for it). A row
#      whose value is still in `<...>` placeholder form counts as absent, same
#      as the file not existing at all — this is the "handle honestly rather
#      than guess past" case the Task's own text names explicitly.
#   3. Neither available: this step SKIPS ENTIRELY, prints exactly why, and
#      exits this step (not the whole run) with success — a consumer who has
#      not yet filled project_params.md §1, or chosen not to pass the flags,
#      must see an ordinary "nothing to do here yet" outcome, not a failure.
mcp_extract_param_row() {
  local file="$1" label="$2"
  # Table row shape: "| <label...possibly with its own `backticked` text...> |
  # `value` |" — the greedy `.*` before the capturing group backtracks onto
  # the LAST backtick-quoted span on the line, which is always the value cell
  # (the row label itself may embed its own backtick span, as the host row's
  # "no trailing `/api`" does — grep -F's substring match on $label alone does
  # not care, and the greedy regex below resolves to the last pair regardless
  # of how many earlier pairs the line holds).
  # `|| true`: a table with no such row makes grep exit 1, and under this
  # script's `set -euo pipefail` that would abort the whole run silently from
  # the caller's `$(...)` assignment. An absent row is the legitimate "no
  # coordinates" outcome (an empty string, handled as a skip by the caller),
  # never a failure (#787, MCP-REG-8).
  { grep -F "| $label" "$file" 2>/dev/null || true; } | tail -1 | \
    sed -E 's/^.*`([^`]*)`[[:space:]]*\|[[:space:]]*$/\1/'
}

MCP_HOST=""
MCP_PROJECT_ID=""
MCP_COORD_SOURCE="none"
if [ -n "$MCP_HOST_ARG" ] && [ -n "$MCP_PROJECT_ID_ARG" ]; then
  MCP_HOST="$MCP_HOST_ARG"
  MCP_PROJECT_ID="$MCP_PROJECT_ID_ARG"
  MCP_COORD_SOURCE="--mcp-host / --mcp-project-id flags"
elif [ -f "$TARGET/.claude/project_params.md" ]; then
  ppm_host="$(mcp_extract_param_row "$TARGET/.claude/project_params.md" 'GitLab host')"
  ppm_project_id="$(mcp_extract_param_row "$TARGET/.claude/project_params.md" 'Numeric project id')"
  case "$ppm_host" in \<*\>|'') ppm_host="" ;; esac
  case "$ppm_project_id" in \<*\>|'') ppm_project_id="" ;; esac
  if [ -n "$ppm_host" ] && [ -n "$ppm_project_id" ]; then
    MCP_HOST="$ppm_host"
    MCP_PROJECT_ID="$ppm_project_id"
    MCP_COORD_SOURCE=".claude/project_params.md §1"
  fi
fi

MCP_SERVER_PATH="${MCP_SERVER_PATH_ARG:-.claude/tooling/mcp-gitlab/supervisor.cjs}"
# agent-core Task #578, decision 2: MCP_GITLAB_PROJECT_CONFIG is set on
# every generated/refreshed .mcp.json entry UNCONDITIONALLY, defaulting to
# .claude/mcp-gitlab-config.json (the same path step 5 above seeds from its
# own template) when --mcp-project-config was not given — never left unset
# the way an omitted --mcp-repo-label/--mcp-secrets-dir still is. This is
# what makes context.cjs's own "absent is fatal" fail-stop actually fire
# with the precise placeholder-field message after a re-vendor, instead of
# the vaguer "variable not set" one.
MCP_PROJECT_CONFIG="${MCP_PROJECT_CONFIG_ARG:-.claude/mcp-gitlab-config.json}"

wire_mcp_json() {
  local mcp_abs="$TARGET/.mcp.json"
  local mcp_merge_js
  mcp_merge_js="$(mktemp)"
  cat > "$mcp_merge_js" <<'MCP_NODE_EOF'
'use strict';
const fs = require('fs');
const path = require('path');

const file = process.argv[2];
const targetDir = process.argv[3];
const host = process.argv[4] || '';
const projectId = process.argv[5] || '';
const repoLabel = process.argv[6] || '';
const secretsDir = process.argv[7] || '';
const projectConfig = process.argv[8] || '';
const serverPath = process.argv[9];
const coordSource = process.argv[10];
// Layer role names the PREVIOUS sync's vendored manifests declared (MCP-LROLE-9); empty/absent: none.
const prevRolesFile = process.argv[11] || '';

if (!host || !projectId) {
  console.log(
    '.mcp.json: SKIPPED — no determinable GitLab host/project id. Pass ' +
      '--mcp-host and --mcp-project-id together, or fill .claude/project_params.md ' +
      '§1 (GitLab host, Numeric project id) and re-run.',
  );
  process.exit(0);
}

// Single source for the role list — the SAME tooling/mcp-gitlab/policy.cjs
// export tooling/mcp-gitlab/context.cjs itself validates MCP_GITLAB_ROLE
// against at runtime (MCP-ID-1..3), read from the
// copy step 2 of THIS SAME run already vendored to the target's own
// .claude/tooling/mcp-gitlab/policy.cjs — never a second, hand-typed copy of
// the seven role names that could drift from it.
let ROLES;
try {
  ({ ROLES } = require(path.join(targetDir, '.claude', 'tooling', 'mcp-gitlab', 'policy.cjs')));
} catch (e) {
  console.log(
    '.mcp.json: SKIPPED — could not load the role list from .claude/tooling/mcp-gitlab/policy.cjs: ' +
      e.message,
  );
  process.exit(0);
}
if (!Array.isArray(ROLES) || ROLES.length === 0) {
  console.log('.mcp.json: SKIPPED — .claude/tooling/mcp-gitlab/policy.cjs exports no usable ROLES list');
  process.exit(0);
}

let original = null;
let originalParsed = null;
let data = {};
if (fs.existsSync(file)) {
  original = fs.readFileSync(file, 'utf8');
  try {
    data = JSON.parse(original);
    originalParsed = JSON.parse(original);
  } catch (e) {
    console.error('ERROR: ' + file + ' is not valid JSON, refusing to overwrite it: ' + e.message);
    process.exit(1);
  }
}
if (data === null || typeof data !== 'object' || Array.isArray(data)) {
  console.error('ERROR: ' + file + ' is not a JSON object, refusing to overwrite it');
  process.exit(1);
}
if (!data.mcpServers || typeof data.mcpServers !== 'object' || Array.isArray(data.mcpServers)) {
  data.mcpServers = {};
}

// Merge, never clobber (same discipline as wire_settings_json()'s own
// settings.json merge): any mcpServers entry NOT named mcp-gitlab-<role> is a
// consumer's own, unrelated MCP server and is left completely alone. For an
// entry that IS one of ours, `command`/`args` are set ONLY when the entry is
// being created fresh here — never rewritten on an entry that already
// exists, which is what lets this repository's own .mcp.json (source-tree
// server path, no .claude/ prefix) survive its own self-re-vendor
// unweakened, with no special case. The env coordinate keys are the part
// that IS always kept current: MCP_GITLAB_HOST/MCP_GITLAB_PROJECT_ID/
// MCP_GITLAB_ROLE/MCP_GITLAB_PROJECT_CONFIG on every run (new or existing
// entry alike — MCP_GITLAB_PROJECT_CONFIG unconditionally since agent-core
// Task #578, the bash caller having already defaulted it to
// .claude/mcp-gitlab-config.json when --mcp-project-config was not given),
// plus MCP_GITLAB_REPO_LABEL/MCP_GITLAB_SECRETS_DIR only when this run was
// given a value for them — an unset override never deletes a value already
// sitting there from an earlier run or a consumer's own edit.
let created = 0;
let refreshed = 0;
for (const role of ROLES) {
  const name = 'mcp-gitlab-' + role;
  let entry = data.mcpServers[name];
  const isNew = !entry || typeof entry !== 'object' || Array.isArray(entry);
  if (isNew) {
    entry = { command: 'node', args: [serverPath], env: {} };
    data.mcpServers[name] = entry;
    created++;
  }
  if (!entry.env || typeof entry.env !== 'object' || Array.isArray(entry.env)) entry.env = {};
  const envBefore = JSON.stringify(entry.env);
  entry.env.MCP_GITLAB_HOST = host;
  entry.env.MCP_GITLAB_PROJECT_ID = String(projectId);
  entry.env.MCP_GITLAB_ROLE = role;
  if (repoLabel) entry.env.MCP_GITLAB_REPO_LABEL = repoLabel;
  if (secretsDir) entry.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  if (projectConfig) entry.env.MCP_GITLAB_PROJECT_CONFIG = projectConfig;
  if (!isNew && JSON.stringify(entry.env) !== envBefore) refreshed++;
}

// A role the previous run's layer set declared and this run's does not loses its server entry, because the
// server would refuse that role at launch (MCP-LROLE-9). Only an entry named after such a role is removed; an
// entry no layer role of the previous run owns stays whatever its name.
const removedRoles = [];
if (prevRolesFile && fs.existsSync(prevRolesFile)) {
  for (const r of fs.readFileSync(prevRolesFile, 'utf8').split('\n').filter(Boolean)) {
    if (ROLES.includes(r)) continue;
    if (Object.prototype.hasOwnProperty.call(data.mcpServers, 'mcp-gitlab-' + r)) {
      delete data.mcpServers['mcp-gitlab-' + r];
      removedRoles.push(r);
    }
  }
}

// Deep-value equality, not JSON.stringify(data, null, 2) === original text.
// A hand-authored .mcp.json (this repository's own included — single-line
// `args` arrays, e.g. `["tooling/mcp-gitlab/supervisor.cjs"]`) never matches
// JSON.stringify's own multi-line array formatting byte-for-byte, even when
// every value is identical. Comparing by TEXT would therefore "update" the
// file — reformatting every entry's args array, printing NOT-yet-armed, and
// leaving a spurious diff behind — on every single idempotent re-run, which
// is exactly the "does not survive a self-re-vendor unweakened" failure this
// step's own header comment promises NOT to cause (measured empirically
// against a scratch copy of this repository's own .mcp.json — Task #290's
// own rehearsal). Comparing by VALUE means a run that changes nothing really
// writes nothing, and existing formatting survives untouched for as long as
// nothing about it actually needs to change.
//
// Task #303 rework round 1: `deepEqual()` is now the shared
// `tooling/deep-equal.cjs` — see wire_settings_json()'s own merge_js for the
// full rationale (why a second, byte-identical copy was wrong, and why this
// require() is unconditional rather than ran/armed-gated like the ROLES load
// above). Both merge steps require the SAME target-vendored copy.
//
// Task #303 rework round 2: wrapped for an actionable failure message, and
// MOVED to immediately before this require's first actual use — same two
// changes, same reasoning, as wire_settings_json()'s own merge_js; see that
// copy's header comment for the full rationale (in particular the
// relative-`targetDir` masking hazard this move closes), not restated here.
let deepEqual;
try {
  deepEqual = require(path.join(targetDir, '.claude', 'tooling', 'deep-equal.cjs'));
} catch (e) {
  console.error(
    'ERROR: could not load .claude/tooling/deep-equal.cjs from ' +
      targetDir +
      ' (' +
      e.message +
      '). The tooling layer did not land in this target — re-run bootstrap.sh to restore it.',
  );
  process.exit(1);
}

if (originalParsed !== null && deepEqual(data, originalParsed)) {
  console.log(
    '.mcp.json: already up to date (unchanged) — ' + ROLES.length +
      ' role entries, coordinates from ' + coordSource,
  );
  process.exit(0);
}
const out = JSON.stringify(data, null, 2) + '\n';
fs.writeFileSync(file, out);
if (removedRoles.length > 0) {
  console.log('.mcp.json: layer no longer selected — removed the server entry of ' + removedRoles.join(', '));
}
if (original === null) {
  console.log('.mcp.json: created with ' + created + ' role entries (coordinates from ' + coordSource + ')');
} else {
  console.log(
    '.mcp.json: updated — ' + created + ' entries created, ' + refreshed +
      ' existing entries refreshed (coordinates from ' + coordSource +
      '); every other entry and every existing args/command left untouched',
  );
}
// The hard constraint, restated at the one point a consumer actually sees it
// (Task #290): generating (or refreshing) .mcp.json in the working tree does
// NOT arm gitlab-fence.cjs / gitlab-secrets-file-fence.cjs — that check reads
// .mcp.json from git HEAD, on purpose (MCP-FENCE-5, MCP-FENCE-6: fail-closed host
// discovery), never the working tree this run just wrote. Weakening that to
// collapse this into a single pass is exactly what Task #290 forbids.
console.log(
  '.mcp.json: NOT yet armed — commit this file, then re-run bootstrap.sh (or press ' +
    '/sync-instructions) so gitlab-fence.cjs reads it from git HEAD. See MCP-REG-10.',
);
MCP_NODE_EOF
  node "$mcp_merge_js" "$mcp_abs" "$TARGET" "$MCP_HOST" "$MCP_PROJECT_ID" "$MCP_REPO_LABEL_ARG" "$MCP_SECRETS_DIR_ARG" "$MCP_PROJECT_CONFIG" "$MCP_SERVER_PATH" "$MCP_COORD_SOURCE" "$ROLE_PREV_ROLES"
  rm -f "$mcp_merge_js"
}

journaled .mcp.json wire_mcp_json

# The one warning a consumer must not miss: printed after every wiring line, in the end-of-run block (before
# the module-layer notice below, which stays the script's last statement). Written by wire_settings_json's merge step only when the consumer's own "outputStyle" is
# something other than the Architect style (an absent key or the Architect style leaves the file empty).
if [ -s "$TMP_FILES.stylenote" ]; then
  echo
  cat "$TMP_FILES.stylenote"
  # tooling/apply.sh names a file here to repeat every end-of-run warning as its own final output.
  if [ -n "${AGENT_CORE_WARNINGS_FILE:-}" ]; then cat "$TMP_FILES.stylenote" >> "$AGENT_CORE_WARNINGS_FILE"; fi
fi

# ---------------------------------------------------------------------------
# Last step — module-lifecycle state check. Self-contained on purpose: it reads
# only $TARGET, $LAYERS and $TAG, defines one function and calls it once, so it
# can be merged beside any other end-of-run notice without touching either.
#
# The module lifecycle is the opt-in `stack/modules` layer. Two silent failures
# are possible for a consumer that predates it, and both are reported here,
# loudly, on stderr (never a non-zero exit — the vendoring itself succeeded):
#   1. SIGNS OF MODULES WITHOUT THE LAYER. The project's own files still say it
#      has modules — a module-lifecycle_overrides.md with no active `## 0.`
#      "not applicable" section (the old default asserted modules), or a filled
#      "## Module map" in the Architect's project_patterns.md — but the layer is
#      not in --layers, so no role receives a single module rule. Silenced by an
#      explicit `"noModules": true` in .claude/mcp-gitlab-config.json (the
#      project's own declaration beats an inferred sign).
#   2. A DANGLING IMPORT. .claude/AGENTS.md still @-imports module-lifecycle.md,
#      which is no longer vendored (pruned as stale): the import loads nothing.
# Detection is by heuristic text reads, never a parse of prose: a false positive
# costs one warning, a false negative costs the silence this step exists to end.
# ---------------------------------------------------------------------------
warn_modules_layer_state() {
  local agents_abs="$TARGET/.claude/AGENTS.md"
  local override_abs="$TARGET/.claude/module-lifecycle_overrides.md"
  local patterns_abs="$TARGET/.claude/skills/architect/project_patterns.md"
  local config_abs="$TARGET/.claude/mcp-gitlab-config.json"
  local signs="" layer_selected=0 no_modules=0

  case ",$LAYERS," in *,stack/modules,*) layer_selected=1 ;; esac

  # 2. dangling import — relevant whether or not the layer is selected.
  if [ -f "$agents_abs" ] && [ ! -f "$TARGET/.claude/module-lifecycle.md" ] \
     && grep -Eq '^@module-lifecycle\.md[[:space:]]*$' "$agents_abs"; then
    {
      echo ""
      echo "WARNING: .claude/AGENTS.md still imports @module-lifecycle.md, which is no longer vendored."
      echo "  The import loads nothing. Remove the @module-lifecycle.md and @module-lifecycle_overrides.md lines from"
      echo "  .claude/AGENTS.md, with the Part 3 lead-in and the two module-lifecycle rows of its routing table."
      echo "  The module rules now come from the opt-in stack/modules layer (see .claude/stack/modules/README.md"
      echo "  when the layer is selected)."
    } | tee -a "${AGENT_CORE_WARNINGS_FILE:-/dev/null}" >&2
  fi

  # 1. signs of modules without the layer.
  [ "$layer_selected" -eq 0 ] || return 0
  if [ -f "$config_abs" ] && grep -Eq '^[[:space:]]*"noModules"[[:space:]]*:[[:space:]]*true' "$config_abs"; then
    no_modules=1
  fi
  [ "$no_modules" -eq 0 ] || return 0

  # An override file with no ACTIVE (outside an HTML comment) `## 0.` section
  # still asserts what the old seeded default asserted: the project has modules.
  if [ -f "$override_abs" ] && ! awk '
      { line = $0; out = ""
        while (length(line) > 0) {
          if (in_c) { i = index(line, "-->"); if (i == 0) { line = "" } else { line = substr(line, i + 3); in_c = 0 } }
          else { i = index(line, "<!--"); if (i == 0) { out = out line; line = "" } else { out = out substr(line, 1, i - 1); line = substr(line, i + 4); in_c = 1 } }
        }
        # Deliberate: matches "## 0." and "## 0. (amend)" alike - any active section 0 means the project
        # addressed applicability itself, so the "no active section 0" sign is not raised.
        if (out ~ /^##[[:space:]]+0\./) found = 1
      }
      END { exit(found ? 0 : 1) }' "$override_abs"; then
    signs="$signs
  - .claude/module-lifecycle_overrides.md exists and declares no active \"## 0.\" not-applicable section"
  fi

  # A filled module map: a bullet under "## Module map" with no <...> placeholder left in it.
  if [ -f "$patterns_abs" ] && awk '
      /^##[[:space:]]+Module map[[:space:]]*$/ { in_map = 1; next }
      /^##[[:space:]]/ { in_map = 0 }
      in_map && /^[[:space:]]*[*-][[:space:]]/ && $0 !~ /<[^>]*>/ { found = 1 }
      END { exit(found ? 0 : 1) }' "$patterns_abs"; then
    signs="$signs
  - .claude/skills/architect/project_patterns.md carries a filled \"Module map\""
  fi

  [ -n "$signs" ] || return 0
  {
    echo ""
    echo "================================================================================"
    echo "WARNING: this project shows signs of modules, but the module rules are NOT active."
    echo "================================================================================"
    echo "Signs found:$signs"
    echo ""
    echo "The module lifecycle (one change = one module, Frozen modules, Bucket A / Bucket B review"
    echo "closure, the module map and module::* labels) is the opt-in stack/modules layer. It is not"
    echo "in this run's layers [$LAYERS], so no role receives any of it."
    echo ""
    echo "To activate it, re-run with the layer added:"
    echo "  --layers $LAYERS,stack/modules   (tag $TAG)"
    echo ""
    echo "If this project has no modules, declare it instead: set \"noModules\": true in"
    echo ".claude/mcp-gitlab-config.json (this warning then stops)."
    echo "================================================================================"
  } | tee -a "${AGENT_CORE_WARNINGS_FILE:-/dev/null}" >&2
}

warn_modules_layer_state

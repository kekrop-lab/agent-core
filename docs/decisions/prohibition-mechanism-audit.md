# Decisions & History — prohibition/mechanism audit

Companion decision record for Task #420 (Issue #412's first move). Not tied to one vendored file's own
structure — it sweeps five surfaces at once (`core/workflow.md`, `core/field-notes.md`,
`docs/task-report.md`, `core/module-lifecycle.md`, every role `core/skills/*/SKILL.md`) against the
mechanism inventory built from `tooling/hooks/*.cjs`, `tooling/mcp-gitlab/policy.cjs` +
`tooling/mcp-gitlab/tools/*.cjs`, `MCP_GITLAB_PROJECT_ID` pinning, `tooling/instructions-drift.sh`, and
the gating CI jobs in `.gitlab-ci.yml`. No file under `core/`, `stack/` or `tooling/` was modified to
produce this record — measurement only, per the Task's own "Done when".

**Standard of evidence** (the same one #407 applied to `core/workflow.md` §7, in both directions): a row
names a specific mechanism — file, matcher, refusal text/behaviour, read from the code — or it says **no
mechanism: load-bearing prose**. "Surely a hook catches that" is never a row. Where a mechanism exists but
only *partially* covers the prose prohibition, the row says so explicitly and names the gap — a partial
mechanism dressed up as a full one is exactly the failure mode this Task exists to prevent.

Nothing here is read by any checker; a stale note here blocks no pipeline.

---

## Part 1 — Mechanism inventory

### A. `tooling/hooks/*.cjs` (PreToolUse/SessionStart hooks)

| Hook | Matcher | What it actually denies |
|---|---|---|
| `bash-host-guard.cjs` | `Bash`, Windows (`win32`) only | `find /`, `find /proc`(+`/proc/registry*`), and `cd / && find .` — an unscoped MSYS-root walk. Fails open off-Windows and on any unexpected payload. |
| `command-resolve.cjs` | — (library only) | Shared wrapper-unwrapping (`env`, `nice`/`nohup`/`command`/`xargs`/`timeout`, bare `(...)` subshell) consumed by `git-bans-guard.cjs`, `commit-message-guard.cjs`, `gitlab-fence.cjs`. No PreToolUse registration of its own. |
| `commit-identity-guard.cjs` | `Bash` | `git commit` whose statically-known `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL` are missing or not a pair recorded in `project_params.md` §7's table, **or** whose checkout already carries a repository-**local** `user.name`/`user.email` (the #379 WIDENING leg). Gates the `git commit` invocation only — it does **not** deny a bare `git config user.name <value>` command by itself; that command runs, and only the *next* `git commit` in that checkout is refused until the local value is unset. |
| `commit-message-guard.cjs` | `Bash` | `git commit` whose statically-known new message (`-m`/`-F <file>`/heredoc-fed `-F`/bundled `-am`) carries a closing-keyword next to an item reference (`Closes #N` etc.). Does not resolve `-C`/`-c`/`--reuse-message`/`--reedit-message`/`--fixup` or an editor-composed message. |
| `git-bans-guard.cjs` | `Bash`, every session | Five legs, unconditional: (1) a credential-shaped argument (`://<user>:<secret>@`) anywhere on a `git` command line; (2) `git remote set-url`; (3) `git config [--replace-all] remote.<name>.url`/`pushurl` **set** (a plain `--get` read stays allowed); (4) `--no-verify`/`-n` on `git commit`; (5) `--no-verify` on `git push`; (6) a force-push shape on `git push` (`-f`/`--force`/`--force-with-lease`/a force-moving `+<refspec>`). **Does not cover** `git branch -D` or a bare `git config user.name/email <value>` SET (see the row above — that gap is closed only retroactively, at the next `git commit`). |
| `gitlab-fence.cjs` | `Bash`, every session, **armed only** when the committed `.mcp.json` names a determinable GitLab host (true on this repo) | Any `glab` invocation at all; a `curl`/`wget` call reaching the project's GitLab host; any command referencing a path under the secrets directory. The secrets-path check is a **literal substring match with no shell-variable expansion** — `$SECRETS_DIR/coder.pat` is invisible to it; only a literal `.claude/secrets/...` token is caught. `git` is the one carve-out. |
| `gitlab-host-discovery.cjs` | — (library only) | Shared "does this project have a determinable GitLab host" answer, consumed by `gitlab-fence.cjs` and `bootstrap.sh`'s own arming decision. |
| `gitlab-secrets-file-fence.cjs` | `Read|Write|Edit|Glob|Grep`, armed on the identical condition as `gitlab-fence.cjs` | A file-tool call whose resolved path (following real symlinks/junctions via `fs.realpathSync`) lands inside the secrets directory. Known, accepted gap: a bare `Glob` with no path override can enumerate a PAT file's *path* (never its content). |
| `glab-identity.cjs` | `Bash` | A `glab` invocation with no inline `GITLAB_TOKEN` in the same command string (exempts `--version`/`--help`/`config get`). It does **not** itself distinguish `glab auth login` / `glab config set token` from any other subcommand — an inline token satisfies the check regardless of how destructive the call is to the shared config. On this repo the gap is closed anyway by `gitlab-fence.cjs`'s blanket `glab` denial (both are armed here); a project that vendors `tooling` but never adopts the MCP server would have only this narrower guard, which would let `GITLAB_TOKEN=x glab auth login` through. |
| `session-hygiene.cjs` | `Skill` | A `Skill` call when the transcript already carries a *different* role's `[Claude Log | <Role>]` banner. |
| `shell-tokenize.cjs` | — (library only) | Shared quote-aware, order-sensitive, here-doc- and substitution-aware tokenizer consumed by the `Bash`-matched hooks above. |
| `subagent-status-line.cjs` | `statusLine` renderer | Not a guard — no PreToolUse denial of any kind, cosmetic only. |
| `vendored-file-write-fence.cjs` | `Write|Edit` | A call whose `file_path` resolves (lexical `path.resolve`, case-insensitive, **no** `fs.realpathSync`) to a path `.claude/instructions.yml` lists as vendored. Fails open on a missing/unreadable/malformed manifest. |
| `version-check.cjs` | `SessionStart` | Advisory only — never blocks anything. |
| `worktree-isolation-guard.cjs` | `Bash` | A **dispatched sub-session's own** `checkout`/`switch`/`stash`/`reset`, or a force-moving `branch -f`/`--force`, run against the shared **main** checkout (`git rev-parse --show-toplevel` == the main checkout root, resolved via `--git-common-dir`). **Never fires when the call's own cwd is already a worktree of its own**, and **never fires for the Architect's own interactive session** — as of Task #456, gated on `CLAUDE_CODE_CHILD_SESSION` in the process environment, not on a resolved role: the former last-banner heuristic (`session-hygiene.cjs`'s own mechanism, reused via `active-role.cjs`) was measured to resolve to the orchestrating Architect from inside every dispatched sub-session, never the dispatched role's own identity, so this hook took its `allow()` branch on every call for the entire time it used that resolver — it never once fired for the property it exists to protect until this rewrite. No carve-out for `checkout -b` — denied exactly like a mid-flight branch move. |

### B. `tooling/mcp-gitlab/` (the MCP server itself)

* **`policy.cjs`'s `ROLE_TOOL_MATRIX` + `checkToolPermission`** — default-**deny**: an execution role may call only reads plus the exact tool names its own matrix entry lists.
  * No execution role's entry carries `work_item_create`/`work_item_update`/`label_create`/`label_add`/`label_remove`/`labels_ensure`/`status_transition`/`handoff_accept`/`item_close`/`item_block`/`item_unblock`/`item_reopen`/`mr_merge`/`mr_close`/`tag_create`/`tag_delete`/`release_create`/`release_delete`/`milestone_*`/`variable_*`/`sibling_issue_create` — all Architect-only (`FULL_ACCESS_ROLES = ['architect']`).
  * Coder / DevOps / Tech-Writer: reads + `handoff_signal` + `mr_create`/`mr_update` (narrowed Draft-only, `narrowMrDraftOnly`) + `mr_thread_reply`. **No `mr_thread_resolve`, no `mr_label_verify`** — the tool is simply absent from the matrix, not merely narrowed.
  * Reviewer / QA: reads + `handoff_signal` + `mr_thread_create`/`mr_thread_reply` + `mr_thread_resolve` (narrowed: **own-thread-only**, `narrowResolveOwnThreadOnly`, checking `context.threadAuthorRole` resolved live from GitLab by `server.cjs`, never from the call's own arguments) + `mr_label_verify` (narrowed: `narrowApprovalLabelOnly` — Reviewer may only **add** `review::approved`, QA only **add** `qa::passed`; a `remove` action is refused outright).
  * Runner: reads only.
  * `handoff_signal` maps to `null` narrowing — **deliberately unenforced** "own Task only": the tool's own description states this outright ("NOT enforced by this server ... it is the caller's own discipline").
* **`mr_create`** — the server always creates the MR as Draft **regardless of the caller's own `draft` argument**. **`mr_update`** — never changes the MR's own draft state (agent-core Task #642, fixing #640): a draft MR stays draft (a changed title keeps/gets the same `Draft:`/`WIP:` prefix `mr_create` applies), a non-draft MR stays non-draft (a changed title is sent exactly as given, no prefix added). Both refuse a closing-keyword hit in the final title/description.
* **`mr_merge`** — Architect-only. Checks green head pipeline, `review::approved`/`qa::passed` (when required), zero unresolved threads **counted** (never `blocking_discussions_resolved`), branch ancestry against the target, and a closing-keyword scan across the MR title/description **and every commit in range**, then un-drafts and merges in one call.
* **`label_add`/`label_remove`/`work_item_create`/`work_item_update`** — refuse the structural label family (`status::`, `issue::`, `kind::`, `repo::`, `blocked`, `handoff::`, `review::`, `qa::`; `work_item_create`/`update` also refuse `follow-up` outside its own dedicated path) up front. Only `status_transition`/`handoff_accept`/`handoff_signal`/`item_block`/`item_unblock`/`park_answer` may touch those families, each through its own narrow, coupled operation.
* **`validateLabelSet`** (`policy.cjs`) — enforces exactly-one `status::`/`repo::`/`kind::` label whenever a full label set is checked (`work_item_create`).
* **`validateStatusTransition` / `TASK_GRAPH` / `ISSUE_GRAPH`** — refuses any `status::`/`issue::` move not on the declared edge list; `status_transition`/`handoff_accept` perform the remove-old+add-new as **one** coupled request (no window with two labels or none).
* **`report_append_dispatch`/`report_patch_dispatch`** — refuse a caller-supplied `started`/`ended` on a `dispatches[]` entry outright (server stamps its own clock at call time).
* **`report_finalize`** — refuses a call with `fields` omitted or an empty object; validates every mined field against the JSON Schema, refusing a prose value in place of a structured one; refuses `outcome` unless `code.commits` is exactly `0`.
* **`tag_create`/`release_create`** — refuse if the tag already exists; neither ever moves an existing tag.
* **`labels_ensure`** — takes **no target-iid argument at all**; cannot mutate any item's own labels by construction, not merely by convention.
* **`sibling_issue_create`** — the *only* tool that writes to a different project's tracker; every other tool acts on the single `MCP_GITLAB_PROJECT_ID` the server process was started with.

### C. `MCP_GITLAB_PROJECT_ID` pinning

Read once, at process start (`context.cjs`/`gitlab-context.cjs`'s `requireEnv('MCP_GITLAB_PROJECT_ID')`), and never re-read or accepted as a per-call argument on any tool. Every REST/GraphQL call the server issues is scoped to that one numeric project id for the server's entire lifetime. Combined with `gitlab-fence.cjs`'s blanket `glab`/`curl`/`wget` denial, this makes "no cross-project tracker mutation" **mechanically true** for every tool except the one deliberately-built exception, `sibling_issue_create` (which takes an explicit `targetPath`).

### D. Drift guard (`tooling/instructions-drift.sh` + CI)

`sha256sum -c --strict` over every file `.claude/instructions.yml` lists, plus a `git ls-files`-driven completeness check — **reports**, never mutates, any vendored file whose on-disk bytes disagree with the manifest, or any file present/missing relative to what the manifest and the filesystem each claim. Wired as the `instructions-drift` CI job; a real **merge gate** only insofar as this project's own pipeline-success merge setting is on (`project_params.md` §4). Its scope is exactly `.claude/` — it says nothing about `core/`, `stack/`, `tooling/`, `tests/`, `docs/`, `README.md` or `bootstrap.sh`.

### E. Gating CI jobs (`.gitlab-ci.yml`)

* **`closing-keyword-guard`** — verify-stage; runs `tooling/closing-keyword-guard.sh` against the MR's own commit range plus title/description. A **detector** for the closing-keyword property (`mr_merge`, above, is the boundary — already correctly documented as such in `core/workflow.md` §10's own worked example).
* **`instructions-drift`** — the CI half of Part D above.
* **`check-task-numbers`** — enforces "a vendored instruction file carries no task-number references" (the axis is `*.md` under `core/`/`stack/`/`tooling/` — never the tree, per `coder/project_patterns.md`'s own account) via `scripts/check-task-numbers.sh`.
* **`check-hooks-wired`** — verifies every shipped hook file is actually wired into the vendored tree's own `.claude/settings.json` hook config — a meta-check on Part A's own deployment, not an independent prohibition mechanism of its own.
* Every other `*-test` job (`worktree-isolation-guard-test`, `git-bans-guard-test`, `commit-identity-guard-test`, `vendored-file-write-fence-test`, `hook-tokenizers-test`, `mcp-gitlab-test`, `merge-gate-legs-test`, …) is a **regression test** for one of the mechanisms above (verifies it still behaves as documented) — not itself a new enforcement mechanism over ordinary work.
* **GitLab's own branch protection** (protected-branch rules on the default/release branch, an execution role's PAT scoped below Maintainer) is a **platform mechanism, external to this repository's own tooling** — real where a project actually configures it, but not code this repository ships or this audit can verify from the tree alone; rows that rely on it are marked accordingly.

---

## Part 2 — Sweep of the five surfaces

Verdict shorthand: **MECH** = mechanism-enforced (mechanism named); **PARTIAL** = a mechanism exists but does not cover the full prose claim (gap named); **NONE** = no mechanism found — load-bearing prose.

### Method (how the row set below was produced, and how to re-run it)

Each of the five surfaces was read **end-to-end, section by section, in the file's own heading order**
(`grep -nE "^## " <file>` lists that order for `core/workflow.md` and `core/field-notes.md`; the same
walk was done by hand for `docs/task-report.md`, `core/module-lifecycle.md` and each `core/skills/*/SKILL.md`,
which carry shorter or numbered-list structure instead of `##` headings throughout). Inside every section,
every sentence stating a restriction, an exclusivity claim, or an outright ban was extracted as a row
candidate — using a fixed anchor-term checklist as a **first-pass flag, not the enumeration method itself**:
`MUST NOT`, `STRICTLY PROHIBITED`, `never`/`NEVER`, `only`, `exclusiv(e/ely)`, `cannot`, `prohibited`,
`not permitted`, `refuses`, `sole`, `reserved for`, `-only` (e.g. "Architect-only").

**Why a bare keyword count could not be the method on its own — measured, not assumed:** `grep -rioc` for
just `never` and `only` across the five surfaces returns 144 and 93 hits in `core/workflow.md` alone (51/26
in `field-notes.md`, 74/38 in `task-close.md`), the great majority of them incidental prose ("never
accepted as caller input" describing a tool's own behaviour, "the only file that…" as a plain description)
rather than a normative restriction on an agent. A pure keyword pass would both over-generate (every
incidental hit becomes a row) and under-generate (a genuine restriction phrased without any anchor word —
e.g. `core/workflow.md` §6's "Marking ready and merging are the Architect's actions alone", which names no
anchor term at all — would be silently skipped). The keyword list above is therefore used only to
double-check, on a second pass, that no anchor-bearing sentence in a section was missed by the first,
close, end-to-end read — never as the sole discovery step.

**Deduplication:** a prohibition restated in more than one surface (the byte-identical "Repository
Workflow" closing section shared by six of the seven role `SKILL.md` files is the clearest case) is folded
into one row rather than repeated per file — see the "Shared boilerplate" table under
`core/skills/*/SKILL.md` below, which sweeps that shared text once and lists only each role's own
*distinct* restrictions separately.

**Reproducing this row set:** for each of the five surfaces, read every section end-to-end in heading
order; for each sentence matching the anchor list above (case-insensitive) or otherwise phrasing a
restriction/exclusivity/ban, decide whether it is normative (an instruction binding an agent's own action)
or incidental (descriptive prose, e.g. characterizing a tool's behaviour rather than restricting what an
agent may do); fold a restatement already covered by an earlier row into that row instead of adding a new
one; then check the resulting candidate against Part 1's mechanism inventory above and assign **MECH** /
**PARTIAL** / **NONE** per the standard of evidence stated at the top of this document.

**Known blind spot this method does not close:** a restriction conveyed **only** through structure rather
than a prose sentence — a state-machine diagram, a table with no accompanying "must"/"never"/"only"
wording, or an example that implies a rule without stating it — would not surface even under the full
end-to-end read, because the read was for normative *sentences*. None of the five surfaces swept here
carries a prohibition in that shape (each vendored file states its restrictions in prose, even where a
graph like `TASK_GRAPH` exists — the graph lives in `policy.cjs`, Part 1, not in the swept text itself),
so this gap is not known to have cost a row in the table below, but it is a limit of the method, not a
claim that no such case could ever exist in a future revision of these files.

### `core/workflow.md`

| § | Prohibition (paraphrased) | Verdict |
|---|---|---|
| §1 | Local edits to this vendored file are prohibited | **MECH** — `vendored-file-write-fence.cjs` denies the `Write`/`Edit` before it lands; `instructions-drift` CI job (Part D) is the boundary that catches any edit landing anyway (e.g. via a raw filesystem write outside the harness's own tools). |
| §2 | Renumber/remove a section of this file — don't | **NONE** — prose convention only. |
| §2 | "An agent MUST NOT invent [a `module::`] one" | **MECH** — `label_create` (and `work_item_create`'s label-setting) is absent from every execution role's `ROLE_TOOL_MATRIX` entry (Part B); an execution role cannot create *any* label, `module::` included. Additionally, `label_create` refuses a `module::*` name where the project config declares `"noModules": true`. |
| §2 | An Issue carries exactly one `issue::` label at a time | **MECH** — `validateStatusTransition`/`ISSUE_GRAPH` + the coupled remove-old/add-new request `status_transition` performs (Part B). |
| §3 | Every execution role is read-only on the tracker except adding `handoff::done` | **MECH** — `ROLE_TOOL_MATRIX` default-deny (Part B). |
| §3 | A `status::*` transition not on the table is inadmissible | **MECH** — `TASK_GRAPH`/`validateStatusTransition` (Part B). |
| §3 | `blocked` removed only in the two named places (bare-iid half); opaque half only by Architect hand-clear | **NONE** — `label_add`/`label_remove` are Architect-only tools, but nothing validates *when* the Architect may touch `blocked` specifically; the "only these two moments" rule is Architect discretion, not a tool constraint. |
| §3 | Label mutation only via the named MCP tools, never `glab` flag syntax | **MECH** — `gitlab-fence.cjs` denies every `glab` call outright, where armed (true here). |
| §3 | `labels_ensure` is "never a substitute for mutating an item's own labels" | **MECH** — the tool takes no target-iid argument at all (Part B); it cannot mutate an item's labels by construction. |
| §4 | An execution role works only on its own Task's branch — never the default branch, never another Task's | **PARTIAL** — `worktree-isolation-guard.cjs` denies a dispatched role's `checkout`/`switch`/etc. **only against the shared main checkout**; inside a worktree given to the role (the isolated-dispatch path), nothing stops a `git checkout <other-branch>` at all — the hook's own header says so explicitly ("none of these git verbs is denied there"). |
| §4 | "never `git config user.*`, never `git remote set-url`" | **PARTIAL** — `git remote set-url`/`git config remote.*.url` **set** is denied directly (`git-bans-guard.cjs` legs 2-3). `git config user.name/email` **set** is not denied as an invocation; it is only caught retroactively, at the next `git commit`, by `commit-identity-guard.cjs`'s WIDENING leg. |
| §4 | `git branch -d`, never `-D` | **NONE** — no hook inspects `git branch` deletion flags at all (`worktree-isolation-guard.cjs` covers `branch -f`/`--force`, a different flag, not `-D`). |
| §4 | Never force `git worktree remove` blind | **NONE**. |
| §5 | Escalate on warnings — do NOT auto-commit, never suppress a warning | **NONE** — no hook inspects gate output for warnings. |
| §5 | On a failed commit or rejected push: never bypass a hook, never force-push without explicit permission | **MECH** — `git-bans-guard.cjs`'s `--no-verify` legs and force-push leg (Part A). |
| §5 | Do not invent a gate command | **NONE**. |
| §6 | Execution role must never mark the MR ready, never merge it | **MECH** — `mr_create` always forces Draft regardless of the caller's own argument; `mr_update` never changes an MR's own draft state — a draft MR's title always keeps/gets the `Draft:`/`WIP:` prefix, never stripped (agent-core Task #642) — so neither tool ever un-drafts one; the un-draft+merge action (`mr_merge`) is Architect-only (Part B). An execution role has no tool path to un-draft an MR at all. |
| §6 | Never open a second Draft MR alongside one that already exists | **NONE** — `mr_create` has no duplicate-MR check; nothing stops calling it twice. The restraint is the Coder's own instruction-level discipline. |
| §6 | Reference every item as plain `#<iid>`, never `Closes`/`Fixes`/`Resolves`/`Implements` | **MECH**, layered (already correctly self-documented in §10's own "Worked example"): `commit-message-guard.cjs` (commit-time detector) → `mr_create`/`mr_update`'s own check (detector) → CI `closing-keyword-guard` (detector) → `mr_merge` (boundary, re-scans the full commit range + title/description at merge time). |
| §6 | Red-test protection — implementing role MUST NOT delete/weaken/park a QA-committed red test | **NONE** — no hook or CI check detects a weakened/`@Disabled`/removed assertion; the merge gate only sees the pipeline's current colour, not what the diff did to a specific test. |
| §6 | Only a thread's own author resolves it — the implementing role replies, never resolves | **MECH** — Coder's `ROLE_TOOL_MATRIX` entry has no `mr_thread_resolve` at all (tool absent, not merely narrowed); Reviewer/QA's own `mr_thread_resolve` is narrowed to their own-authored threads only (`narrowResolveOwnThreadOnly`, Part B). |
| §6 | Sign-off labels: only Reviewer adds `review::approved`, only QA adds `qa::passed`, add-only | **MECH** — `narrowApprovalLabelOnly` (Part B). |
| §6 | Marking ready and merging are the Architect's actions alone | **MECH** — same as the §6 row above (`mr_merge` Architect-only + forced-Draft `mr_create` + draft-state-preserving `mr_update`). |
| §6 | An MR that must never merge is closed via `mr_close`, never left open | **PARTIAL** (corrected from **MECH** by #421 — the row's own qualifier already said so) — `mr_close` is Architect-only (absent from every execution role's matrix), so *who* may close an MR is mechanism-enforced; but *whether* an Architect actually calls it instead of leaving the MR open is discretion, nothing mechanically forces the close to happen. The "never left open" half is load-bearing prose and stays in the vendored text. |
| §7 | Creation authority: only the Architect creates Issues/Tasks/labels | **MECH** — `work_item_create`/`label_create` absent from every execution role's matrix (Part B). |
| §7 | Cross-project: "no file edit, commit, branch, push or MR in another project's repository" | **NONE** — confirmed by #407's own precedent, unchanged since: no hook or hosting mechanism confines a session's filesystem/git operations to one project's checkout. |
| §7 | Cross-project: every other tracker mutation is "mechanically impossible" | **MECH** — `MCP_GITLAB_PROJECT_ID` pinning (Part C) + `gitlab-fence.cjs`'s CLI denial; already correctly self-documented this way in the current text. |
| §7 | `depends-on`'s first line is machine-readable, never free prose | **MECH** — `work_item_create`/`work_item_update`'s `dependsOn` argument is schema-typed (an array of `{link, kind}` objects, or omitted) — the tool's own input schema cannot accept a free-text sentence in that slot; `validateDependsOnEntry`/`validateDependsOnList` (Part B) further reject a malformed entry. |
| §7 | An opaque `depends-on` reference carries no comma inside a token | **MECH** — `validateDependsOnEntry` requires a non-empty string (shape only, not a comma-count rule per se — but a comma inside the token would simply be swallowed as ordinary string content, not split; the "no comma" instruction is about how a human/agent *writes* the field, not something the validator separately polices). Downgraded to **PARTIAL** — the schema prevents free prose, but does not specifically reject a comma inside one opaque token. |
| §7 | Follow-up: "no invented label" | **NONE** — `label_add`/`label_create`'s structural-family guard covers `status::`/`issue::`/`kind::`/`repo::`/`blocked`/`handoff::`/`review::`/`qa::`, never `module::` or any other project-defined vocabulary; nothing stops inventing a *new* label name outright at the tool level (label_create only validates the naming *pattern*, e.g. rejecting a structural-family collision, never "is this label actually needed"). |
| §7 | Who creates a follow-up: the Architect, never the execution role | **MECH** — same as the "creation authority" row above. |
| §8 | A durable document / vendored instruction file carries no task-number references | **MECH** — `check-task-numbers` CI job (Part E; the rule itself is now written up in `docs/instruction-authoring.md`), scoped to `*.md` under `core/`/`stack/`/`tooling/`. |
| §9 | `glab auth login` / `glab config set token` never run from an automated session | **MECH on this repo** — `gitlab-fence.cjs` denies every `glab` call outright (armed here). **Would be PARTIAL/NONE** on a project that vendors `tooling` without adopting the MCP server: `glab-identity.cjs` alone does not distinguish these destructive subcommands from an ordinary read (see Part A). |
| §9 | Never fall back further than the shared `agent.pat` to the ambient `glab` config | **NONE** — no hook inspects which credential path a role actually used; this is the loader's own written fail-stop discipline. |
| §10 | (Every hook's own "denies ..." line) | **MECH** — already the text's own correct self-description; cross-checked against Part A above and found accurate in every particular, with the two nuances already called out here (the `git config user.*` retroactive-only catch, and the worktree-scoped carve-out on `worktree-isolation-guard.cjs`). |
| §11 | "Overriding the model at dispatch on the agent's own judgment is STRICTLY PROHIBITED" | **NONE** — no hook or MCP check inspects the `Agent` tool's own `model` argument; this is a harness-level capability with no project-side guard in front of it. |
| §11 | Channel loss: the `glab`/`curl` shell fallback stays closed | **MECH** — `gitlab-fence.cjs` (Part A); a static command-shape denial, indifferent to whether the MCP server is actually reachable. |
| §11 | "No other tool can set `handoff::answered`" | **MECH** — `label_add`/`label_remove`/`work_item_update`/`work_item_create` all refuse the `handoff::` family up front (Part B); only `park_answer`/`status_transition` (with `parkedFrom`) touch it. |
| §12 | "The Architect never closes a Task without a human gate" | **NONE** — `item_close` carries no gate-check of its own; the four slash commands (`/dispatch`/`/close`/`/turnkey`/`/release-turnkey`) are prompt-level conventions, not a mechanism `item_close` itself consults. |
| §12 | Milestone create/rename/close/assign is Architect-only | **MECH** — `milestone_create`/`milestone_rename`/`milestone_close` absent from every execution role's matrix (Part B). |
| §12 | Who pushes to the release branch (protected above an execution identity) | **NONE within this repo's own tooling** — real only where GitLab's own branch protection is actually configured (Part E's platform-mechanism note); no hook or MCP check enforces this. |
| §12 | Release notes/tag "never appended afterward" — no post-hoc tag correction | **MECH** — `tag_create` refuses if the tag already exists and never moves one (Part B); the raw-git route to force-move a tag is independently caught by `git-bans-guard.cjs`'s force-push leg (a force-moving `+<refspec>` is generic, not branch-specific). |

### `core/field-notes.md`

| § | Prohibition (paraphrased) | Verdict |
|---|---|---|
| §6 | Authenticate only via inline `GITLAB_TOKEN`; never mutate the shared `glab` config from an automated session | Same as `workflow.md` §9 above — **MECH on this repo** (`gitlab-fence.cjs`), **PARTIAL** on a project without the server adopted (`glab-identity.cjs` alone does not target these specific subcommands). |
| §6 | A permission floor is an escalation — never reach for another role's token or an ambient credential | **NONE** — no hook inspects which credential a call actually used. |
| §6 | A confirmed-dead server is still not grounds to hand-assemble a `glab`/`curl` call | **MECH** — `gitlab-fence.cjs`'s denial is a static command-shape check, indifferent to server health (Part A). |
| §7 | "Standing rule: never `git config user.*` and never `git remote set-url`" | **PARTIAL** — identical finding to `workflow.md` §4 above. |
| §7 | Never put the token on the `git push` command line, in any form | **MECH** — `git-bans-guard.cjs` leg 1, the credential-shaped-argument check (Part A) — matches by shape, deliberately never echoing the matched value. |
| §7 | Never list `.claude/secrets/` in `.worktreeinclude` | **NONE** — `.worktreeinclude` is a plain path list with no validator of its own. |
| §7 | Never reference `$SECRETS_DIR/<role>.pat` outside a command headed by `git`/`glab` | **NONE — explicitly, in the text's own words**: "no shell-variable expansion... The restriction that keeps this safe is discipline, not fence coverage." `gitlab-fence.cjs`'s secrets-path check is a literal substring match (Part A); a variable-expanded reference is invisible to it by the hook's own documented limit. |
| §7 | "Don't switch branches or stash in a shared working copy while a dispatched session is actively using it" (the orchestrating/Architect session) | **NONE** — `worktree-isolation-guard.cjs` deliberately never fires for the Architect's own interactive session (Part A); this specific prohibition binds exactly the session type the hook exempts. |
| §7 | "Reaching into the other worktree to fix this is never the answer" | **PARTIAL** — `worktree-isolation-guard.cjs` covers the branch-mutating verbs (`checkout`/`switch`/`stash`/`reset`/`branch -f`) for a dispatched role; a non-branch-mutating reach into another worktree's files (Read/Write/Edit against a path outside the role's own worktree) has no path-scoping hook at all. |
| §7 | Never force `git worktree remove` blind; STOP and ask on a non-empty diff rather than force past it | **NONE**. |
| §7 | No manual `git worktree add` fallback — escalate instead | **NONE** — this is an instruction not to improvise, with no mechanical block on running `git worktree add` by hand. |
| §9 | Cancel/retry pipelines only via the MCP tools, never a hand-assembled `glab`/`curl` call | **MECH** — `gitlab-fence.cjs` (Part A). |
| §10 | Scope `find` explicitly; never a bare `/` | **MECH** — `bash-host-guard.cjs` (Part A), Windows-only. |
| §11 | "Never assert the MCP channel is down without having measured it" | **NONE** — a reasoning discipline, not something a hook can check. |

### `docs/task-report.md`

| Section | Prohibition (paraphrased) | Verdict |
|---|---|---|
| Overview | A mined field is never prose crammed in to pass the gate | **MECH** — `report_finalize` validates every mined field against the JSON Schema and refuses a non-structured value (Part B). |
| Data Principles | The dispatch window (`started`/`ended`) is "never composed by the Architect and never accepted as input at all" | **MECH** — `report_append_dispatch`/`report_patch_dispatch` refuse a caller-supplied `started`/`ended` outright (Part B). |
| Data Principles | Finalizing "REQUIRES an explicit mined-fields answer — never an omitted one" | **MECH** — `report_finalize` refuses an omitted or empty `fields` argument (Part B). |
| Data Principles | `outcome` only ever alongside `code.commits === 0` | **MECH** — `report_finalize` refuses an `outcome` when `code.commits` is not exactly `0` (Part B). |
| Worktree Cleanup | "Never `--force`, and never remove a worktree that does not meet BOTH properties" | **NONE** — the two-property check (HEAD landed, tree clean) is Architect judgment over `git worktree list` output, not a script or hook. |
| Blocked Label at Close | A close never removes `blocked` on account of an opaque reference; never re-adds it over a deliberate hand-clear | **MECH** — `item_close` clears `blocked` only on dependents whose bare-iid dependencies are all closed and which name no opaque reference; `work_item_update` never removes it while an opaque reference is named and re-adds it only for a newly named one. |
| Parent-Issue Closure Sweep | "Never a full-set label replacement" | **MECH** — no MCP tool in this family exposes a full `labels=` replace at all; every label-mutating tool is add/remove-specific by construction (Part B). |

### `core/module-lifecycle.md`

*(Inert on this repository — `module-lifecycle_overrides.md` §0 declares no modules exist here — but the
Task's own scope names this file as one of the five vendored surfaces to sweep as shipped prose, and this
repository's own mechanism inventory is what any consumer adopting the model would also have available.)*

| § | Prohibition (paraphrased) | Verdict |
|---|---|---|
| header | Local edits to this vendored file are prohibited | **MECH** — identical mechanism to `workflow.md` §1 (`vendored-file-write-fence.cjs` + `instructions-drift`). |
| header | Do not renumber/remove a section | **NONE**. |
| §1 | "An agent MUST NOT invent a `module::*` label" | **MECH** — two mechanisms: `label_create` is absent from every execution role's `ROLE_TOOL_MATRIX` entry (Part B), and `label_create` itself now refuses a `module::*` name when the project config declares `"noModules": true` (this repository does) — a `module::`-specific check. |
| §3 | "A module with no oracle cannot be frozen" | **NONE** — no script verifies oracle existence before a freeze is declared; the freeze is a recorded Architect decision with no gate checking its own entry criteria. |
| §3 | "No open Bucket-B item silently survives a freeze" | **NONE** — no script cross-checks the freeze proposal against an open-thread count. |
| §4 | "A reviewer MUST NOT re-report a finding already present in the module's ledger... while it is Frozen" | **NONE** — no tool cross-checks a new MR thread against a ledger file; this is Reviewer discipline. |
| §4 | "A Bucket-B finding is never promoted by rewording it" | **NONE**. |
| §5 | New scope on a Frozen module requires an explicit re-open "before the implementing Task is dispatched" | **NONE** — nothing checks a Task's own scope against its named module's recorded state before dispatch. |

**General observation for this file specifically:** since this repository carries no `module::*` label at
all (§0 override), essentially none of §1-§5's own machinery (the ledger, the freeze criteria, the
Bucket A/B closure rule) has *any* mechanical counterpart in this codebase's tooling — the one partial
exception is the label-creation restriction: the blanket "execution role cannot create any label"
mechanism, plus `label_create`'s own `module::*` refusal where the config declares `"noModules": true`.

### `core/skills/*/SKILL.md`

Six of the seven role files (`coder`, `devops`, `qa`, `reviewer`, `runner`, `tech-writer`) carry a
byte-identical "Repository Workflow" closing section; its prohibitions are swept once, jointly, then each
role's own distinct restrictions follow.

| Shared boilerplate (§5-§7, all six execution roles) | Prohibition | Verdict |
|---|---|---|
| — | Work only on own Task's branch — never default, never another Task's | **PARTIAL** — identical finding to `workflow.md` §4 (`worktree-isolation-guard.cjs` covers only the shared-checkout path, never a role's own worktree). |
| — | "MUST NOT create, modify, re-status, re-parent, or close any Issue/Task/label... MUST NOT change any `status::*`" | **MECH** — `ROLE_TOOL_MATRIX` default-deny (Part B). |
| — | `handoff::done`: "You may only ADD it: never remove it, and never touch any other label" | **MECH** — `handoff_signal` is implemented as an add-only operation; it has no removal capability at all, per the tool's own description (Part B). |

| Role-specific | Prohibition | Verdict |
|---|---|---|
| Architect §1 | "Do not modify, rewrite, or generate project files... You do not write production code" | **NONE** — the Architect's own interactive session carries full Read/Write/Edit/Bash tool access; no hook or agent-def restriction confines it to non-code files. Pure discipline (the manifesto's own "generation ban", `manifesto.md` §1). |
| Architect §5 | Only the Architect creates/deletes/re-parents/re-prioritizes Issues/Tasks, creates labels, changes `status::*` | **MECH** — the flip side of the shared-boilerplate row above (Part B). |
| Architect §6 | "A self-decided dispatch-time `model` override is STRICTLY PROHIBITED" | **NONE** — same finding as `workflow.md` §11; no mechanism inspects the `Agent` tool's own `model` argument. |
| Architect §6 | A dispatched sub-session "MUST NOT invoke the `Skill` tool" | **MECH, indirectly** — `session-hygiene.cjs` denies a `Skill` call whenever the transcript already carries a *different* role's banner; since a dispatched sub-session shares the dispatching Architect's own transcript lineage (already carrying `[Claude Log | Architect]`), any sub-session's own `Skill("<its role>")` call is denied as a role conflict — a side effect of the general mechanism, not a purpose-built "sub-sessions can't call Skill" check. |
| Coder §1 | Do not proactively update/refactor callers or usages without explicit command | **NONE** — Coder has full Write/Edit (Part above); nothing scopes its edits to the Task's own named files. |
| Coder §5 | "NEVER resolve a reviewer's thread" | **MECH** — `mr_thread_resolve` is entirely absent from Coder's `ROLE_TOOL_MATRIX` entry (Part B) — not merely narrowed, unreachable. |
| Coder §5 | Red-test protection — MUST NOT delete/weaken/park a QA-committed red test | **NONE** — same finding as `workflow.md` §6; no hook detects a weakened assertion or a skip annotation. |
| Coder §6 | "STRICTLY PROHIBITED: Do not write or update unit tests for the existing codebase" without explicit command | **NONE** — Coder's Write/Edit access is unscoped by file content. |
| DevOps §1 | "Do not write, modify, or analyze the project's application business-logic source files" | **NONE** — DevOps's tool grant (`Read, Write, Edit, Bash, Grep, Glob`) carries no path/content restriction to infra-only files. |
| DevOps §2 | Never generate/request real credentials, keys, or IP addresses | **NONE**. |
| DevOps §3 | Do not suggest destructive actions unless explicitly commanded | **NONE**. |
| DevOps §6 | "Tagging and the merge to the default branch are the Architect's steps, not yours" | **MECH** — `tag_create` and `mr_merge` both absent from DevOps's `ROLE_TOOL_MATRIX` entry (Part B). |
| QA §0 (fail-stop) | Never invent an execution oracle on QA's own initiative | **NONE** — a reasoning/escalation discipline, no mechanism. |
| QA §4 | "Do not modify the source (production) code to 'fix' a failing test" | **NONE** — QA's tool grant is unscoped Write/Edit, identical to Coder's and DevOps's. |
| QA §5 | "NEVER park a failing test with `@Disabled`" | **NONE** — same finding as the Coder red-test-protection row. |
| QA §5 | Resolution authority: "ONLY you resolve your threads" | **MECH** — `narrowResolveOwnThreadOnly` for QA's `mr_thread_resolve` (Part B), identical mechanism to Reviewer's own row below. |
| Reviewer §5 | "Read-only on the filesystem... you have no Write/Edit tools" | **MECH** — `core/agents/reviewer.md`'s own `tools:` frontmatter grants `Read, Bash, Grep, Glob, mcp__mcp-gitlab-reviewer` — no `Write`, no `Edit`, at the harness's own tool-allowlist level. |
| Reviewer §5 | Resolution authority: "ONLY you resolve your threads" | **MECH** — `narrowResolveOwnThreadOnly` (Part B). |
| Reviewer §6 | "STRICTLY PROHIBITED: Generating 'Summary', 'Changes', or 'Verification' sections in the chat" | **NONE** — no mechanism inspects assistant chat-output shape. |
| Runner §1 | "Do not write, modify, or structurally analyze source code" | **MECH** — `core/agents/runner.md`'s `tools:` frontmatter is `Read, Bash, Grep, Glob, mcp__mcp-gitlab-runner` — no `Write`, no `Edit`, granted at all. |
| Runner §3 | Zero Fix Policy — do not attempt to fix code, generate patches | **MECH** — same as the row above; there is no tool through which Runner *could* write a patch. |
| Tech-Writer §1 | "Do not change, optimize, or refactor executable code" | **NONE** — `core/agents/tech-writer.md`'s `tools:` frontmatter grants `Edit` (alongside `Read, Bash, Grep, Glob`) with **no file-type or path restriction**; nothing stops an `Edit` call against a `.cjs`/`.sh`/source file. |

---

## Summary count

Of the prohibitions swept above (excluding pure style/renumbering conventions, which are never mechanism
candidates): a majority of the tracker-mutation and role-authority prohibitions are mechanism-enforced,
concentrated in two places — `policy.cjs`'s `ROLE_TOOL_MATRIX` (execution-role tool default-deny) and the
`tooling/hooks/*.cjs` family covering git/GitLab-CLI invocation shapes. The load-bearing-prose rows cluster
in three recognizable groups: (1) **content-quality judgments** no static check can see (a weakened test, a
suggested destructive action, a reworded finding, an invented gate command); (2) **discretion about *when*
an otherwise-permitted mutation is appropriate** (`blocked`'s hand-clear timing, a freeze's own entry
criteria, which worktree state is safe to force); (3) **workspace/file-scope boundaries that would need a
role-specific path fence nobody has built** (DevOps/QA/Tech-Writer's own business-logic/production-code
isolation rules, the cross-project filesystem boundary already settled by #407).

# MCP Coverage Matrix — every GitLab operation an agent performs

**Task #280, the first and gating step of Issue #279 (MCP-only).** Measured against `master` at
`111cdd2`, 2026-08-24. Nothing leaves the instruction set while a row here is open — that ordering is
what #279 calls binding, and it exists because v2.0.0 shipped once with a gap closed in prose and open
in code.

**What this file is for.** Two consumers, both downstream:
* **#282** cuts its work from the rows below. A row's *verdict* says whether it is work.
* **#283** deletes text only where the row that text describes reads `closed`. **#284** audits the
  result against §7's baseline.

**How to read a verdict.** Five values, and the two extra ones are not softenings — they name outcomes
the original three columns could not express:

| verdict | meaning |
|---|---|
| `closed` | an MCP tool performs the operation and applies the rule, and a test names the rule |
| `closed-untested` | a tool applies the rule; no test binds it, so deleting the rule stays green |
| `not-closed` | no tool performs the operation, or a tool performs it without the rule |
| `dissolved` | the "operation" was a `glab`/shell artifact. Under MCP it does not exist to cover; the text describing it is deletable outright, not portable |
| `out-of-scope` | deliberately not handled, with the decision named. Never a synonym for `not-closed` |

**A verdict of `closed` names the binding test; it does not certify that the test was mutated.**
Performing each mutation — delete the rule, watch the named test go red — is #282's own closing act,
stated in its own text. Where this matrix performed a check itself, it says so and gives the evidence.

---

## 1. Method and sources

**Forward pass (§2-§4)** — every GitLab operation an agent performs, enumerated from the four places
they are described today, exactly as #280 names them:
* `core/field-notes.md` §1-§6 — 26 bullets (§7-§10 are git/host/notification mechanics, out of the
  switch's scope by #279's own decision, and measured in §7 rather than judged here);
* `core/workflow.md` — 13 `glab` occurrences, in 3 distinct places;
* `core/agents/<role>.md` step 3 — 6 files, one shape;
* the seven `core/skills/<role>/SKILL.md` — 9 `glab` occurrences.

**Every count below in this §1 is part of the 2026-08-24 measurement named in this file's own opening
line, frozen at commit `111cdd2` — a historical record, not a live claim. It is not updated when the
tool set changes, and must not be read as today's inventory: for the live, mechanically-checked count,
see §11 below.**

**Reverse pass (§6)** — all 53 registered tools walked the other way: does a rule documented in prose
go unapplied by the tool that owns the operation? This is the failure shape the forward pass
structurally cannot see.

**Tool inventory, as measured** — 53 modules under `tooling/mcp-gitlab/tools/`, each registering
exactly one tool (53 modules, 53 names). Routing: 18 in `READ_TOOLS` (every role), 28 in
`ARCHITECT_ONLY_TOOLS`, and the remaining 7 are the per-role write tools named in `ROLE_TOOL_MATRIX`
(`handoff_signal`, `mr_create`, `mr_update`, `mr_thread_create`, `mr_thread_reply`,
`mr_thread_resolve`, `mr_label_verify`).
**#280's own description says "46 registered tools" — that number is stale; it is 53.** Recorded here
rather than corrected silently, because a count is how the reverse pass claims completeness.

**Since #593 (recorded here, not folded into the 2026-08-24 measurement above, same discipline as the
line just above):** `milestone_rename` was removed and replaced by `milestone_update` (title and/or
description, at least one required — never touches state or item assignments). The two counts above
are unaffected (one `ARCHITECT_ONLY_TOOLS` name swapped for another, same class, same total); this file
itself is not yet the checked artifact that would catch a future drift like this mechanically — that is
Task #591's own scope.

**The two structural sweeps `policy.cjs` already ships were reused, not re-implemented**, as #280 asks:
`architect-only-consistency` and `tool-modules-consistency`. **Where they do not reach:** invoked bare
they are vacuous — `{"ok":true,"checkedToolNames":0}` and `{"ok":true,"skipped":true}` respectively.
Both need the real inventory passed in, which `tests/mcp-gitlab-permissions.test.sh` does (and asserts
the bare arm too, deliberately). They check **routing consistency only** — that a name is reachable iff
it is listed, and that every listed name has a real module. Neither can see whether a tool applies a
rule, which is the entire subject of §6. They are a completeness check on the permission tables, not on
coverage.

---

## 2. Forward pass — `field-notes.md` §1: work items via GraphQL

| # | Operation / rule | Tool | Binding test | Verdict |
|---|---|---|---|---|
| 1.1 | Tasks are GraphQL-only; REST cannot create/move one | `work_item_create` | `tests/mcp-gitlab-work-items.test.sh` | `closed` |
| 1.2 | Work-item type IDs are per-instance, never hardcoded | `work_item_create` — `work-items.cjs:91` queries `workItemTypes` at runtime | `tests/mcp-gitlab-work-items.test.sh` | `closed` |
| 1.3 | `glab api graphql --input file.json` sends an empty query | — | — | `dissolved` |
| 1.4 | GraphQL variables via `-f` must be scalars | — | — | `dissolved` |
| 1.5 | Children come from the hierarchy widget, never REST links | `work_item_children`, `work_item_get` | `tests/mcp-gitlab-work-items.test.sh` | `closed` |
| 1.6 | Labels: additive/subtractive only, never a full-set replacement | `label_add`, `label_remove`, `status_transition`, `item_block`/`item_unblock`, `handoff_signal` | `tests/mcp-gitlab-status.test.sh`, `tests/mcp-gitlab-permissions.test.sh` | `closed` |
| 1.7 | Deleting a label anonymizes its history; renaming rewrites it live | no tool deletes or renames a project label | — | `out-of-scope` — the rule is a **consequence**, not a call. No tool can apply it; it must survive the cut as durable knowledge (§8) |
| 1.8 | REST `PUT --input body.json` silently no-ops | — | — | `dissolved` |

**1.3 / 1.4 / 1.8 are the pattern worth naming:** they are not operations at all, they are defects of
one CLI's argument handling. They do not migrate to a tool, they cease to exist. Three of §1's eight
bullets are pure deletion.

---

## 3. Forward pass — `field-notes.md` §2-§6

### §2 — non-ASCII / multiline content over `glab` (5 bullets)

Every bullet describes the **shell/argv encoding boundary**: a body substituted through `-f field=$VAR`,
through `$(cat file)`, or through PowerShell's native-arg splitting. The MCP client never crosses that
boundary — `gitlab.cjs` builds the request body in-process and sends it as JSON.

| # | Rule | Verdict |
|---|---|---|
| 2.1 | Prefer a POSIX shell over PowerShell for tracker mutations | `dissolved` |
| 2.2 | `-f field=$VAR` double-encodes non-ASCII in any shell | `dissolved` |
| 2.3 | Large / non-ASCII bodies go through a UTF-8 no-BOM file and `-F field=@path` | `dissolved` |
| 2.4 | A body can be **partially** mojibake; never blanket-repair a whole string | `out-of-scope` — repair lore, not an operation. Delivered since as the `mojibake-roundtrip` hint row of `tooling/hooks/after-command-hints.cjs`; the field-notes text is gone |
| 2.5 | A CLI-output display artifact is not a storage bug | `dissolved` (the artifact is a `glab`-output pipeline) |

### §3 — Windows / PowerShell quoting and encoding traps (3 bullets)

**This section is NOT GitLab-specific and must not be cut wholesale with §1-§2.**

| # | Rule | Verdict |
|---|---|---|
| 3.1 | PowerShell native-arg quoting breaks `-f`/`-F`; `Out-File -Encoding utf8` writes a BOM | mixed — the `-f`/`-F` half is `dissolved`; the BOM half applies to any file an agent writes: `out-of-scope`; delivered since as the `ps-out-file-utf8-bom` hint row of `tooling/hooks/after-command-hints.cjs`, the field-notes text is gone |
| 3.2 | `curl \| python -c` on Windows decodes via the locale codepage | `out-of-scope` — applies to any read-modify-write an agent does. Delivered since as the `curl-pipe-python-stdin` hint row of `tooling/hooks/after-command-hints.cjs`; the field-notes text is gone |
| 3.3 | A `python -c "..."` inside double quotes lets the shell eat backticks | `out-of-scope` — general Bash-tool mechanics. Delivered since as the `python-c-backtick` hint row of `tooling/hooks/after-command-hints.cjs`; the field-notes text is gone |

### §4 — inline MR discussion threads, the byte-safe recipe (5 invariants)

| # | Invariant | Tool | Verdict |
|---|---|---|---|
| 4.1 | Body from a UTF-8 no-BOM file, never inline; no NUL byte | `gitlab.cjs` — no shell in the path at all | `dissolved` (the cause is designed out, not guarded against) |
| 4.2 | Body normalized to LF before the payload **and** before the comparison baseline | `gitlab.cjs:397` | `closed` |
| 4.3 | Bytes reach the API without an implicit-encoding boundary | `gitlab.cjs` | `dissolved` |
| 4.4 | **Mandatory post-verify**: re-fetch, compare byte-for-byte, account for exactly two server transformations | `gitlab.cjs performVerification()`, opt-in per call via a `verify` block | **`not-closed` — see §6.1. The mechanism exists; several writes do not use it** |
| 4.5 | An anchored note's `type` must come back `DiffNote` | `mr_thread_create` (`mr-thread-create.cjs:110`) | `closed` — `tests/mcp-gitlab-mr.test.sh` |

`tooling/post-mr-note.sh` — the shell implementation of all five — becomes the human escape hatch only
(§8). It is one of the six `curl`-calling vendored scripts §5.1 covers.

### §5 — merging and closing (4 bullets)

| # | Rule | Tool | Binding test | Verdict |
|---|---|---|---|---|
| 5.1 | `blocking_discussions_resolved` lies unless the project forces resolution; **count threads** | `mr_discussions`, and `mr_merge`'s own leg — `mr-discussions.cjs` never fetches the MR resource, so it cannot read that field even by accident | `tests/mcp-gitlab-mr.test.sh`, `tests/mcp-gitlab-merge.test.sh` | `closed` |
| 5.2 | The merge endpoint needs an explicit full 40-character `sha` | `mr_merge` (reads it off the MR itself) | `tests/mcp-gitlab-merge.test.sh` | `closed` |
| 5.3 | Source-branch removal on merge is a per-project setting; the local branch always needs its own cleanup | `mr_merge` **reports, never performs** — by design ("anything git-side" is out of its scope) | `tests/mcp-gitlab-merge.test.sh` | `closed` (the git half is §5.3 residue) |
| 5.4 | A closing keyword auto-closes through **two** independent channels (MR title/description; every commit message) | `mr_merge` checks both; `commit-message-guard.cjs` at commit time; `closing-keyword-guard.sh` in CI | `tests/mcp-gitlab-merge.test.sh`, `tests/closing-keyword-guard.test.sh`, `tests/hook-tokenizers.test.sh` | `closed` — and this is the rule #281 must classify: `mr_merge` is the **boundary**, the other two are **detectors** |

### §6 — `glab` / token / identity discipline (4 bullets)

| # | Rule | Verdict |
|---|---|---|
| 6.1 | `glab` resolves its host from the cwd's git remote; running it elsewhere silently retargets | `dissolved` — the server takes host/project from its own registration (`context.cjs`), never from cwd and never from a call argument |
| 6.2 | `GITLAB_TOKEN` does not persist between tool-call invocations | `dissolved` — the server holds its credential for its process lifetime |
| 6.3 | `glab auth login` / `config set token` clobber every concurrent session | `dissolved` — no shared mutable config exists in the MCP path |
| 6.4 | **CI/CD variables need a project role above Developer; the API returns a bare `403`** | **`closed`** (#288) — `variable_list`/`variable_get`/`variable_set` (Architect-only) rewrite the bare `403` to name the real cause (a role floor, not a bad token) via `context.cjs`'s `withPermissionFloorHint`. Deletion stays deliberately absent, recorded in each module's own header, not silently. Test: `tests/mcp-gitlab-missing-ops.test.sh` — see §5.2 |

---

## 4. Forward pass — `workflow.md`, the agent-defs, the SKILLs

### 4.1 `workflow.md` — 13 `glab` occurrences, 3 places

* **§3, the label-mutation mechanic (lines 244-264).** Already MCP-first at this tag: it names
  `handoff_signal` / `status_transition` / `label_add` / `label_remove` as *the* channel and states the
  `glab` forms are "historical context for humans operating at a terminal". **Verdict `closed`** — what
  #283 cuts here is the retained shell block, not the rule.
* **§9, the identity fail-stop (lines 697-700).** "Never fall through to the ambient `glab` config."
  Half `dissolved` (no ambient config in the MCP path), half surviving: the shared-machine-state warning
  still binds any human or escape-hatch use.
* **§10, the hook inventory (lines 713-731).** Not an operation — it is the enforcement register, and
  #281's subject.

### 4.2 `core/agents/<role>.md` step 3 — one shape, six files

Step 3 is **66-75 % of each agent-def** (measured, LF bytes: 4 480-6 029 of 6 733-8 357). Its six
sub-bullets split cleanly, and the split is the whole reason #283 cannot delete step 3 wholesale.
**The Reviewer is the outlier at 66 %** — it never commits or pushes, so the separate "Commit
identity" and "Push credential" bullets below collapse into one short **Git identity** bullet in its
file alone:

| sub-bullet | fate under MCP-only |
|---|---|
| Fail-stop — identity not configured | **survives** — the MCP server needs the same PAT; only the `glab` half of the sentence goes |
| Another role's PAT is off limits; a permission floor is an escalation | **survives** — behavioural, and §6.4's `403` is its canonical case |
| Workspace boundary | **survives** — git, not GitLab |
| **Token: export `GITLAB_TOKEN` inline for each `glab`/`git` call** | **deletable** — 471-489 bytes per file, ~2.9 KB across the six |
| Commit identity (`GIT_AUTHOR_*` inline) | **survives** — git |
| Push credential (`git-credential-agent.sh`) | **survives** — git |

Step 4's clause *"Prefer these tools over a raw `glab`/`curl` call wherever an equivalent one exists;
the shell-identity steps above still apply for whatever this family does not yet cover"* is the sentence
#283 must rewrite last: **it is currently true**, and §5.2 lists exactly what "does not yet cover"
means.

### 4.3 The seven `SKILL.md` files

Nine `glab` occurrences, all of the form "authenticate per your agent-def / use the vendored script".
No SKILL performs a GitLab operation the agent-defs and `workflow.md` do not already name. **No
independent rows.**

---

## 5. The three rows raised at planning

### 5.1 Is the fence armed by default at a consumer? — **No.**

`bootstrap.sh` wires `gitlab-fence.cjs` and `gitlab-secrets-file-fence.cjs` **conditionally**, on
`mcpJsonCommitted(targetDir)`: a `.mcp.json` committed at the target's own git HEAD naming a
determinable GitLab host. A fresh consumer bootstraps with no `.mcp.json` and no filled
`.claude/project_params.md` §1, so **neither fence is wired**. `bootstrap.sh`'s own step 6 (Task #290)
generates/merges `.mcp.json` itself — from `--mcp-host`/`--mcp-project-id`, or from §1 once it is
filled — so a consumer no longer hand-writes the file; the sequence stays honestly two passes,
though: commit the `.mcp.json` that run wrote, then re-run `bootstrap.sh` (or press
`/sync-instructions`), since the fences read `.mcp.json` from git HEAD and never the working tree a
generate-only run just wrote. A previously-wired entry is actively removed when the condition stops
holding (fail-toward-usable: disarming leaves an operation with a replacement, arming over nothing
leaves one without).

**Consequence, stated plainly: "agents have no alternative to the MCP" is a property of an *adopted*
consumer, not of the instruction set.** For everyone else it remains prose. #283 must not write the
stronger sentence.

**A second, narrower gap in the same property, named in the hook's own header (~line 421) and nowhere
an agent reads:** the fence resolves `sh -c '...'` but **cannot see inside a script file**
(`bash foo.sh`). **Nine vendored scripts are live instances of that shape as of §11's own mechanically-
checked inventory (Task #591; six at this row's original writing, 2026-08-24)** — `closing-keyword-
guard.sh`, `merge-gate-legs.sh`, `milestone-reconcile.sh`, `milestone-reconcile-adoption.sh`,
`pipeline-wait.sh`, `post-mr-note.sh`, `provision-identities.sh`, `provision-tracker.sh`,
`sync-instructions.sh` — every one of which reaches the project's own GitLab host with `curl`, every one
through a single authenticated `curl -K -` wrapper each, which keeps the token off the command line by
feeding the header through stdin (`sync-instructions.sh` no longer carries the `--header
"PRIVATE-TOKEN: ..."` command-line-argument exception this row originally recorded — a since-closed
inconsistency, not a live one). **None of the nine invokes `glab`** — the only `glab` string among them
sits inside a comment in `provision-tracker.sh`. The count is not the point — §11 exists precisely so
this row never needs a hand re-count again — the shape is the point, and all nine have it. Whether that
is a bypass or an intended carve-out for vetted tooling **is written down nowhere**.
`not-closed`, and squarely #281's question: the fence is a boundary against a direct call and a
non-boundary one level down.

### 5.2 Does the orchestrating Architect session still need `glab`? — **Yes, today.**

Evidence for the negative side first: **this entire run — readiness pre-pass, park, answer, three status
transitions, item reads, list, children — was driven through MCP tools with zero `glab` calls.** That is
real, and it is most of the job. What still has no MCP path:

| operation | why it is needed | status |
|---|---|---|
| **Raw MR discussions — ids and bodies** | `workflow.md` §6: "the unresolved threads ARE the rework list". `mr_discussions` still returns **counts only** (`countUnresolvedDiscussions` → `{totalDiscussions, resolvableCount, unresolvedCount, resolvedCount}`); `mr_thread_reply` / `mr_thread_resolve` **require** a `discussionId` — now readable through `mr_thread_list` (#287, `tools/mr-thread-list.cjs`): every discussion's own id and, per note, author/createdAt/body/resolvable/resolved and diff position, paginated (`fetchAllPages`) | **`closed`** |
| Same, second consumer | `tooling/mine-severity.cjs` read only the raw `GET .../discussions` document before #287; it now also accepts `mr_thread_list`'s own normalized shape (`{mrIid, threads:[...]}`, auto-detected, no flag) via an explicit adapter, `fromMcpThreadListShape()` — the raw path stays live unchanged (still the documented `glab api ... \| mine-severity.cjs` recipe, `adoption/v1.27.0.md`) | `closed` |
| **Closing a Task or an Issue** | `item_close` is broken (§6.2). #276 was closed through `glab` for exactly this reason | `not-closed` — see #286 |
| Deleting a tag or a Release | the v2.0.0 withdrawal needed it; only `tag_create` / `release_create` existed | `closed` (#288) — `tag_delete`/`release_delete`, Architect-only, report GitLab's own refusal (e.g. a protected-tag rule) verbatim rather than translating it. Test: `tests/mcp-gitlab-missing-ops.test.sh` |
| Project CI/CD variables | §6.4; release-path operation | `closed` (#288) — see §6.4 |
| Protected branches / tags configuration | one-off provisioning | `closed` (#430) — `protected_branches_list`/`protected_tags_list`, READ, every role's reach (not Architect-only); no create/update/delete for protected refs, a deliberate scope boundary, not a gap |
| Pipeline / job retry | `pipeline_get`, `job_log` read; nothing retried | `closed` (#288) — `pipeline_retry`/`job_retry`, Architect-only; `job_retry`'s own header documents that GitLab returns a NEW job id, unlike `pipeline_retry`'s unchanged pipeline id. Test: `tests/mcp-gitlab-missing-ops.test.sh` |

**Therefore the standing "do not pull `master` into the orchestrating session's own checkout" constraint
SURVIVES the switch** — it is not retired by #279 as filed. It retires when the first three rows above
close. Recording this is the point of the row: the constraint has already cost two wrong diagnoses by
making a session reason from a stale tree.

**Two facts measured during this Task's own review round, both worth keeping:**

* **The constraint's cost is larger than "stale text".** The harness resolves a dispatched
  `subagent_type` from the **session's own project directory**, so the Reviewer dispatched for this MR
  was loaded from a `.claude/agents/reviewer.md` pinned at `v1.27.0`, whose frontmatter reads
  `tools: Read, Bash, Grep, Glob` — the `mcp__mcp-gitlab-reviewer` entry that `master` adds was simply
  not there. **A held-back checkout therefore dispatches roles with a stale *tool allowlist*, not only
  stale instructions.** Same mechanism as note 15813's finding that arming is a property of the
  checkout rather than of the task; this is its second consequence.
* **An agent holding `Bash` can reach the MCP server directly, around the harness allowlist.** That
  Reviewer completed its review by invoking `tooling/mcp-gitlab/server.cjs` over stdio as a JSON-RPC
  peer. **The permission model held where it matters** — the server pins the role from its own launch
  environment (`context.cjs`, #258), never from anything a call passes, so the session still acted as
  `reviewer` with `reviewer`'s own PAT and `ROLE_TOOL_MATRIX` narrowing. But it means **the harness
  allowlist is not a boundary; the server's own role pinning is.** #281 should classify the pair
  explicitly, because the two are easy to mistake for one guarantee.

### 5.3 What legitimately stays with the shell

**Git, entirely** — commit, push through `tooling/git-credential-agent.sh`, merging the default branch
into a task branch, worktree add/remove, local branch cleanup, `log` / `diff` / `status`.
`gitlab-fence.cjs` carves out `git` and only `git`, deliberately. `field-notes.md` §7-§10 must keep
covering all of it, unchanged: identity and workdir isolation (§7), commit-message mechanics (§8),
CI-wait and notification discipline (§9), the `find /` trap (§10). Plus: running tests, the drift guard,
and the `node` tooling scripts — none of which touch GitLab.

---

## 6. Reverse pass — a tool with no rule

### 6.1 The post-verify rule is applied by some writes and not by others — `not-closed`

`field-notes.md` §4 invariant 4 is unconditional: *"MANDATORY — not optional, and a 201/200 alone is not
enough."* `gitlab.cjs` implements it once, correctly, and throws `GitlabVerificationError` on mismatch —
but **it runs only when the calling tool passes a `verify` block**, and verification "is skipped only
when `verify` is not given at all". Measured across every write in the family:

* **verified** (a `verify` block reaches `client.rest`): the whole notes family via
  `tools/lib/notes.cjs` (`comment_post`, `comment_update`, `park_ask`, `park_answer`, `report_open`,
  `report_append_dispatch`, `report_finalize`), plus `mr_create` (`mr-create.cjs:136`),
  `mr_thread_create` (`:99`), `mr_thread_reply` (`:55`), `mr_update` (`:128`) and `mr_merge` (`:210`).
* **NOT verified, and text-carrying:** **`work_item_create` and `work_item_update`** — `work-items.cjs`
  contains no `verify` at all, so the **Issue/Task description**, the single largest non-ASCII body in
  the system and the one carrying the `**RU:**` summary block, is written with no post-write check;
  `release_create` (the Release description — release notes ran to 5 345 bytes at v2.0.0);
  `milestone_create` / `milestone_rename` (title).
* not verified, no free text: `branch_create`, `branch_delete`, `tag_create`, `milestone_close`,
  `mr_thread_resolve`, and **`mr_label_verify`** — despite its name, it sends
  `PUT .../merge_requests/:iid` with `add_labels` and no `verify` block
  (`mr-label-verify.cjs:64-69`). A label name is not free text, so the risk is nil; it is listed here
  so the inventory reads the same way in both directions.
* **One partial, worth its own line:** `mr_update` passes `verify` unconditionally but **compares
  exactly one field per call** — the description when both are being changed, the title otherwise
  (`mr-update.cjs:125-137`, and it says so). A combined title-and-description update therefore leaves
  the **title** unverified. That is a deliberate, documented narrowing of the rule, not an omission —
  but it is a narrowing, and #281 should classify it rather than let the tool's own comment be the only
  record.

The corruption class §4 guards is a *shell* boundary the MCP path does not cross, so the practical risk
is low — but that is an argument for **narrowing the written rule**, not for leaving code and prose
disagreeing. #282 closes it one of two ways: add `verify` to the five text-carrying writes, or scope the
rule in text to shell-composed bodies. **Not both, and not neither.**

### 6.2 `item_close`, `item_reopen`, `work_item_list` — one root cause, three live defects

**Root cause:** the GraphQL `WorkItemState` enum is `OPEN` / `CLOSED`; REST's is `opened` / `closed`.
Three call sites compare a value read from the **GraphQL** node against the **REST** vocabulary.

**Evidence (live, this session, zero mutations):** `item_close` on the already-closed #276 returns
`#276 is already "CLOSED", not opened — nothing to close`. The uppercase enum is what `node.state`
actually holds.

| site | code | consequence |
|---|---|---|
| `item-close.cjs:102` | `node.state !== 'opened'` | **refuses every item, open or closed.** The close path below the guard is unreachable. Already filed as **#286** |
| `item-reopen.cjs:89` | `node.state !== 'closed'` | **mirror defect: refuses every item.** **Not previously known — found by this matrix** |
| `work-item-list.cjs:47` | `children.filter(c => c.state === a.state)` | **worse shape: no refusal at all.** `work_item_list(parent, state:"opened")` returns `{"items":[]}`; the same call without `state` returns all six children. **Verified live on Issue #279.** **Not previously known** |

**Why all three are green in CI:** `tests/mcp-gitlab-status.test.sh:167` seeds its fake work-item node
with `state: 'opened'` — the REST vocabulary, in a fixture standing in for a **GraphQL** response.
`item_close` and `item_reopen` each have happy-path *and* refusal tests, and both pass, because the
fixture agrees with the bug rather than with GitLab.

**This is a fourth verdict shape the matrix's own three columns cannot express, and it is the most
dangerous one: `covered, tested, green — and dead in production`.** #282 must therefore close two
things, not one: the three call sites, **and** the fixture fidelity that hid them. A fixture that
contradicts the API turns a test suite into a second source of false confidence — the exact failure
#279 exists to end.

**Third-order consequence, load-bearing:** `/turnkey`'s and `/release-turnkey`'s Issue mode enumerate an
Issue's **open** children. Through `work_item_list(parent, state)` that enumeration returns empty, and
the readiness pre-pass reports "nothing to run" for an Issue with six open children. It fails open and
it fails silently — #275's lesson, now for the third time.

### 6.3 Rules a tool owns but does not apply — smaller rows

| rule | source | tool | verdict |
|---|---|---|---|
| MR titles and descriptions are **English-only** | `workflow.md` §6 | `mr_create`, `mr_update` | `closed` (#692) — both tools refuse a title/description carrying a letter of a non-Latin script (`checkEnglishOnly`, the same Unicode-script definition as the commit-message hook, #691); the sentence itself is gone from `workflow.md` §6. Test: `tests/mcp-gitlab-mr.test.sh` |
| A task branch's `<iid>` must name a real Task | `workflow.md` §4 | `branch_create` validates the **pattern** only (`validateTaskBranch`), never that the iid exists | `not-closed`, minor |
| A description opens with the communication-language summary block | `workflow.md` §2/§7 | `work_item_create` **requires** `summary` + `summaryLanguage` + `english` | `closed` — since #688 `summaryLanguage` is also compared with the project's `communication_language` and a Russian project's summary must contain a Cyrillic letter; for any other non-English language only the language code is compared, so the server still cannot verify the summary is actually written in it |
| `mr_discussions` is deliberately unable to read `blocking_discussions_resolved` | `field-notes.md` §5 | `mr_discussions` never fetches the MR resource | `closed` — a rule enforced by construction. The model to copy |
| Notes pagination beyond 100 | `tools/lib/notes.cjs` header | `listNotes` fetches one page | `out-of-scope`, self-declared. Named here so #284 does not rediscover it |

### 6.4 Where the two structural sweeps do not reach

Neither `architect-only-consistency` nor `tool-modules-consistency` inspects a handler. Every row in
§6.1-§6.3 is invisible to both, and both report `ok` at this commit. **A green structural sweep is not
coverage evidence** — recording that is part of this matrix's answer to "walk the tools in the other
direction".

---

## 7. Baseline measurement — taken before any cut

Per #280: this must be recorded now, or #284 reconstructs "before" from git history.

**Every byte figure below is LF bytes** — `tr -d '\r' < file | wc -c`, equal to the git blob size for a
tracked file. **State this or the baseline is not reproducible, and it is not a formality:** a Windows
working tree with `core.autocrlf=true` (this repo's own condition) materializes every one of these
files as CRLF, inflating a naive `wc -c` by exactly one byte per line — 1 207 bytes on `workflow.md`
alone. Worse, the two obvious ways to measure disagree with each other: `wc -c < file` counts the CR
bytes, while `sed -n 'A,Bp' file | wc -c` silently drops them (`field-notes.md` §4 invariant 2 names
this exact trap for `awk`; `sed` has it too on this host). An earlier draft of this table mixed both
vocabularies. **#284 must re-measure the same way** — LF bytes — or its "after" column will not be
comparable to this "before" one. Line counts are unaffected either way.

**Portable source (`core/`, what #283 cuts) versus this repo's own loaded copy (`.claude/`, one
re-vendor behind at this commit — its pin names the withdrawn v2.0.0 tag):**

| file | `core/` LF bytes | lines | `.claude/` LF bytes | lines |
|---|---:|---:|---:|---:|
| `workflow.md` | 105 464 | 1 207 | 104 399 | 1 196 |
| `field-notes.md` | 35 144 | 416 | 33 804 | 402 |
| `task-close.md` | 24 164 | 316 | 24 253 | 317 |
| `module-lifecycle.md` | 13 741 | 208 | 13 830 | 209 |
| `manifesto.md` | 12 157 | 74 | 12 246 | 75 |
| `project_params.md` (template / this repo's own) | 12 990 | 196 | **75 614** | **833** |
| `workflow_overrides.md` (template / own) | 3 838 | 71 | 11 249 | 160 |
| `AGENTS.md` (template / own) | 8 579 | 127 | 11 099 | 145 |
| `module-lifecycle_overrides.md` (template / own) | 4 402 | 86 | 1 621 | 26 |
| `agent_config.md` (template / own) | 2 407 | 46 | 839 | 22 |

`agent_config.md` is git-ignored, so the `.claude/` figure is measured from the main checkout — a
worktree carries none (`field-notes.md` §7).

**Agent-defs and role files (`core/` for the cut targets, this repo's own `.claude/` for
`project_patterns.md`; LF bytes / lines):**

| role | `agents/<role>.md` | of which step 3 | `SKILL.md` | `project_patterns.md` |
|---|---:|---:|---:|---:|
| coder | 8 357 / 25 | 5 993 (71 %) | 11 339 / 85 | 7 786 / 105 |
| devops | 7 941 / 25 | 5 999 (75 %) | 7 143 / 73 | 2 591 / 39 |
| qa | 8 018 / 25 | 5 975 (74 %) | 10 696 / 93 | 1 183 / 16 |
| reviewer | 6 733 / 24 | **4 480 (66 %)** | 11 151 / 105 | 2 774 / 41 |
| runner | 7 900 / 25 | 5 999 (75 %) | 5 716 / 55 | 2 305 / 36 |
| tech-writer | 7 947 / 25 | 6 029 (75 %) | 6 743 / 60 | 3 896 / 52 |
| architect | — (interactive only) | — | 19 436 / 111 | 4 905 / 65 |

Step-3 spans are the lines between the `3.` and `4.` markers — 12-19 in every file except
`reviewer.md`, where step 4 starts at line 19 and step 3 is therefore 12-18 (§4.2 explains why).

**Gate commands (`core/commands/`):** `close.md` 4 006 / 65 · `dispatch.md` 7 126 / 104 ·
`turnkey.md` 9 931 / 141 · `release-turnkey.md` 14 696 / 192.

**What a session actually loads — the number #284 audits.** Measured on the `.claude/` copies
throughout, since those are what is loaded. Common set (`AGENTS.md` + `manifesto.md` +
`agent_config.md` + `module-lifecycle_overrides.md` + `workflow.md` + `workflow_overrides.md` +
`project_params.md` + `field-notes.md`): **250 871 LF bytes / 2 859 lines.** Adding each role's own
three files (`agents/<role>.md` + `SKILL.md` + `project_patterns.md`):

| session | LF bytes | lines |
|---|---:|---:|
| dispatched **coder** | 278 531 | 3 076 |
| dispatched **devops** | 268 724 | 2 998 |
| dispatched **qa** | 270 946 | 2 995 |
| dispatched **reviewer** | 271 707 | 3 031 |
| dispatched **runner** | 266 970 | 2 977 |
| dispatched **tech-writer** | 269 635 | 2 998 |
| interactive **architect** (+ `task-close.md` + `module-lifecycle.md`) | **313 384** | **3 562** |

**Two observations the numbers make, neither of them expected:**
1. **`project_params.md` is this repo's second-largest loaded file — 75 614 bytes, 833 lines, 30 % of
   the common set** — and it is *project-owned*, so #283's cut of portable text does not touch it. Its
   §8 alone (project-specific hooks) is 244 lines.
2. **The addressable cut is smaller than it looks.** `field-notes.md` §1-§6 is 19 348 bytes / 235 lines
   (§7-§10: 14 602 / 165; header: 1 194 / 16) — but §3's three bullets and §1.7 / §2.4 survive as
   general shell and consequence lore. The agent-defs' deletable `Token:` bullet is 2 872 bytes across
   the six files. **A defensible upper bound on the portable cut is ~22-24 KB — about 8-9 % of a
   dispatched role's load.** #284 should measure against that, not against "field-notes and step 3
   disappear".

---

## 8. What survives the cut, and where it goes

Per #279's decision, `glab` shell recipes are **not deleted** — they move to **one file under `docs/`,
unmaintained, never loaded by an agent**. That file must carry: `field-notes.md` §1.7 and §2.4 (label
history, mojibake repair), §3's general shell/encoding traps (the §2.4 and §3 text has since moved into the hint rows of `tooling/hooks/after-command-hints.cjs`), the
`post-mr-note.sh` five-invariant recipe as the human escape hatch, and the `glab` / `curl` forms
`workflow.md` §3 currently retains as "historical context for humans".

`field-notes.md` §7-§10 stay where they are, untouched. Git is not GitLab.

---

## 9. Summary — what #282 has to close

Open rows, in the order their cost argues for:

1. **§6.2 — three live defects from one enum mismatch, plus the fixture that hid them.** Two of the
   three were unknown before this matrix; one (`work_item_list`) fails silently and already breaks
   Issue-mode dispatch. Fixture fidelity is part of the fix, not a follow-up.
2. **§5.2 — no tool returns MR thread ids or bodies.** Blocks `workflow.md` §6's rework list for every
   role and `task-close.md`'s severity mining for the Architect. This is what keeps `glab` alive in the
   orchestrating session, and with it the "do not pull `master`" constraint.
3. **§6.1 — post-verify applied unevenly**, on five text-carrying writes including the Issue/Task
   description, plus `mr_update`'s one-field-per-call narrowing. Close by code or by narrowing the
   text; the current state is prose and code disagreeing about a rule written as mandatory.
4. **§5.1 — the fence's two honesty gaps:** not armed by default at a consumer, and blind to a script
   file. Both are #281's boundary-versus-detector question before they are #282's code.
5. **§6.4 / §5.2 — four operations with no tool at all.** Three closed by #288 (CI/CD variables, tag and
   Release deletion, pipeline/job retry — all Architect-only, all now with a tool). Item close/reopen
   stays open — it is `not-closed` for a different reason (`item_close`/`item_reopen` are BROKEN, not
   absent, §6.2) and is #286's own subject, deliberately not touched here (#288's own "Deliberately not
   here" note).
6. **§6.3 — the small rows:** the MR-language rule with no enforcement, `branch_create`'s unchecked iid.

**A closed row is not re-opened by #283 without a measurement.** The rule that made this matrix
necessary is the one it ends on: a gap closed in prose and open in code is how v2.0.0 shipped the first
time.

---

## 10. Load audit — before / after the cut (#284)

**Precondition, satisfied.** §7 above recorded the "before" figures, in LF bytes, before any cut. This
section supplies "after" and the deltas — it does not re-measure "before" from git history, per #284's
own hard precondition.

### 10.1 Method and which tree each figure comes from

**Bytes are LF bytes, measured identically to §7:** `tr -d '\r' < file | wc -c` — every CR byte stripped
before counting, equal to the tracked git blob size. This is deliberately **not** `wc -c` (which counts
the CR half of every CRLF line ending on this Windows/`core.autocrlf=true` checkout, inflating the true
byte count by one byte per line) and deliberately **not** `sed -n 'A,Bp' file | wc -c` (which silently
*drops* those same CR bytes on this host, per `field-notes.md` §4 invariant 2 — the two naive
measurements disagree with each other, and only the explicit `tr -d '\r'` form is reproducible either
way the working tree happens to be checked out). Line counts (`wc -l`) are unaffected by CR either way.
Verified: `core/manifesto.md` and `core/module-lifecycle.md` — untouched by the whole #279 epic — measure
byte-for-byte identical to §7's own `core/` column with this exact command, confirming this section
measures the same way §7 did.

**Which tree "before" and "after" come from, per file category — the question this Task's own dispatch
names as the one easy to get wrong:**

* **Vendored files** (`workflow.md`, `field-notes.md`, `task-close.md`, `module-lifecycle.md`,
  `manifesto.md`, `core/agents/<role>.md`, `core/skills/<role>/SKILL.md`) — **before** is §7's `.claude/`
  column (what a session in this repository actually loaded on the day the baseline was taken, since
  `.claude/` was this repository's real, currently-pinned copy then, same as now); **after** is measured
  fresh in `core/`, at this branch's base commit `e08415a` (the merge of #283). This repository's own
  `.claude/` is **not** re-measured for these files as "after": it is deliberately still pinned to the
  same tag it was pinned to when §7 was taken (`workflow_overrides.md` §12's one-tag lag — the
  self-re-vendor happens on a separate `chore/agent-core-v2.0.0` branch, not yet merged as of this
  Task). Measuring `.claude/` for these files would report zero change, truthfully — and uselessly,
  since it would not answer what the cut actually did to the text. `core/` is the tree the cut landed
  in, and it is what every *future* consumer's `.claude/` becomes at the next re-vendor — including this
  repository's own, once its self-re-vendor lands.
* **Project-owned files that mirror a `core/templates/` seed** (`AGENTS.md`, `workflow_overrides.md`,
  `project_params.md`, `module-lifecycle_overrides.md`, `agent_config.md`) — both before and after are
  this repository's own `.claude/` copy (main checkout, for the git-ignored `agent_config.md`): these
  files are never re-vendored, so `.claude/` is the only tree that was ever true for them, before or
  after. `core/templates/` values are reported separately (§10.2) where they moved, purely as evidence of
  what the *template* a future consumer starts from changed by — not as this repository's own "after".
* **`project_patterns.md`** (per role) — same reasoning: this repository hand-maintains its own, never
  from a template; before and after are both `.claude/skills/<role>/project_patterns.md`.

**Confirmed empirically, not assumed:** `git diff --stat` between §7's baseline commit (`530fad5`) and
this Task's base commit (`e08415a`) touches exactly two files under `.claude/` —
`.claude/project_params.md` (+117/-2 lines) and `.claude/workflow_overrides.md` (+11/-2 lines) — and
**neither change is #283's**: both come from Task #289 (the `contract-check.cjs` expensive-leg gate) and
Task #290 (`bootstrap.sh` generating the consumer's own `.mcp.json`), which landed in the same window for
unrelated reasons. Every other project-owned `.claude/` file (`AGENTS.md`, `module-lifecycle_overrides.md`,
`agent_config.md`, all six `project_patterns.md`) is byte-for-byte unchanged since the baseline — verified
by direct re-measurement, not inferred from the diff being silent. §10.6 accounts for the two that moved.

**Approximate tokens — an approximation, not a tokenizer count.** Reported as `round(bytes / 4)`, the
common English-prose/Markdown heuristic (~4 bytes per BPE-style token). This project runs no tokenizer
locally to verify it, so treat the token columns as **±15-20% error bars**, wider on files with a lot of
code spans, tables or non-ASCII text (denser tokenization) and narrower on plain prose. Byte and line
counts above are the measured figures; tokens are derived, and are named as such everywhere they appear.

### 10.2 Per-file table — the seam files and their templates

**The `after` column for a vendored file is a projection, not a raw measurement — read `†` as "this
file does not exist yet."** `after` is measured fresh in `core/` (§10.1), and `core/`'s own source copy
never carries the `<!-- VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core -->`
line `bootstrap.sh` prepends to every `.claude/` copy of a vendored file at vendoring time — but the
`.claude/` copy a role actually loads after the next re-vendor **will** carry that line again, same as
every `.claude/` copy of this file ever has. A raw `core/` figure therefore understates what a session
will really load by exactly one header: **89 bytes / 1 line, added back to the raw `core/` byte/line
count (not to the derived `~tok` estimate, which is rounded from the corrected byte count instead) for
every row marked `†` below** — `workflow.md`, `field-notes.md`, `task-close.md`, `module-lifecycle.md`,
`manifesto.md`, and (§10.3, §10.4) each role's own `agents/<role>.md` and `SKILL.md`. A project-owned
row (`AGENTS.md`, `workflow_overrides.md`, `project_params.md`, `module-lifecycle_overrides.md`,
`agent_config.md`) never carries this header at all — it is never re-vendored — so none of them is
marked and none is adjusted. **The check that this was applied to the right set, not the wrong one:**
`manifesto.md` and `module-lifecycle.md` are §10.1's own positive control, named there as untouched by
the whole #279 epic — once compensated, both must read **Δ 0 B / 0 L**, not the **-89 B / -1 L** an
uncompensated `core/` figure reads against a `.claude/`-with-header `before`. They do, below.

| file | tree | before (B / L / ~tok) | after (B / L / ~tok) | Δ bytes | Δ lines |
|---|---|---:|---:|---:|---:|
| `workflow.md` | `core/` | 104 399 / 1 196 / 26 100 | 112 733 / 1 285 / 28 183 `†` | **+8 334** | **+89** |
| `field-notes.md` | `core/` | 33 804 / 402 / 8 451 | 22 956 / 274 / 5 739 `†` | **-10 848** | **-128** |
| `task-close.md` | `core/` | 24 253 / 317 / 6 063 | 24 228 / 316 / 6 057 `†` | -25 | -1 |
| `module-lifecycle.md` | `core/` | 13 830 / 209 / 3 458 | 13 830 / 209 / 3 458 `†` | **0** | **0** |
| `manifesto.md` | `core/` | 12 246 / 75 / 3 062 | 12 246 / 75 / 3 062 `†` | **0** | **0** |
| `AGENTS.md` | `.claude/` (own) | 11 099 / 145 / 2 775 | 11 099 / 145 / 2 775 | 0 | 0 |
| `workflow_overrides.md` | `.claude/` (own) | 11 249 / 160 / 2 812 | 12 174 / 169 / 3 044 | **+925*** | **+9*** |
| `project_params.md` | `.claude/` (own) | 75 614 / 833 / 18 904 | 86 816 / 948 / 21 704 | **+11 202*** | **+115*** |
| `module-lifecycle_overrides.md` | `.claude/` (own) | 1 621 / 26 / 405 | 1 621 / 26 / 405 | 0 | 0 |
| `agent_config.md` | `.claude/` (own, main checkout) | 839 / 22 / 210 | 839 / 22 / 210 | 0 | 0 |

`†` — **projected, not measured — the raw `core/` figure plus the 89-byte / 1-line `<!-- VENDORED -->`
header the next re-vendor will re-add to this file's `.claude/` copy** (see the paragraph above the
table). Confirmed empirically, this Task's own rework round 2: `diff <(git show
530fad5:.claude/module-lifecycle.md) <(git show e08415a:core/module-lifecycle.md)` differs by exactly
that one header line and nothing else — the file's own content is unchanged, which is why the corrected
row above reads **Δ 0 B / 0 L**, matching `manifesto.md`'s own corrected row, both exactly as the control
requires. The raw (uncompensated) `core/` figures this correction replaces were: `workflow.md` 112 644 /
1 284 / 28 161; `field-notes.md` 22 867 / 273 / 5 717; `task-close.md` 24 139 / 315 / 6 035;
`module-lifecycle.md` 13 741 / 208 / 3 435; `manifesto.md` 12 157 / 74 / 3 039 — each 89 B / 1 L lighter
than the corrected figure above, and each read as a small further negative delta (`module-lifecycle.md`
and `manifesto.md` -89/-1 apiece) before this correction, discovered against those two files acting as
the very control this paragraph now names.

`*` — **not attributable to #283 or the cut** — §10.1 and §10.6. For reference, the `core/templates/`
seeds these last five files are hand-filled from: `AGENTS.md` 8 579/127 (unchanged), `workflow_overrides.md`
3 838/71 (unchanged), `project_params.md` 12 990 → 13 106 B / 196 → 197 L (**+116/+1**, #283's own — a
short pointer replacing a `glab`-recipe line in the template), `module-lifecycle_overrides.md` 4 402/86
(unchanged), `agent_config.md` 2 407/46 (unchanged).

**Common set (`AGENTS.md` + `manifesto.md` + `agent_config.md` + `module-lifecycle_overrides.md` +
`workflow.md` + `workflow_overrides.md` + `project_params.md` + `field-notes.md`), same eight files §7
totaled:** before **250 871 B / 2 859 L** (§7's own figure) → after **260 484 B / 2 944 L** `†` (three of
the eight — `manifesto.md`, `workflow.md`, `field-notes.md` — are vendored and therefore carry the `†`
projection above; +267 B / +3 L of this after-figure is that projection, not raw `core/` content) →
**Δ +9 613 B (+3.8%) / +85 L**. This is a **net increase**, not a saving — §10.6 explains why, in full.

### 10.3 Per-file table — agent-defs, `SKILL.md`, `project_patterns.md` (all six execution roles)

| role | `agents/<role>.md` (`core/`) B/L | `SKILL.md` (`core/`) B/L | `project_patterns.md` (`.claude/`, own) B/L |
|---|---:|---:|---:|
| coder | 8 357/25 → 7 975/24 (**-382/-1**) | 11 339/85 → 11 362/85 (**+23/0**) | 7 786/105 → 7 786/105 (0) |
| devops | 7 941/25 → 7 557/24 (**-384/-1**) | 7 143/73 → 7 143/73 (0) | 2 591/39 → 2 591/39 (0) |
| qa | 8 018/25 → 7 642/24 (**-376/-1**) | 10 696/93 → 10 696/93 (0) | 1 183/16 → 1 183/16 (0) |
| reviewer | 6 733/24 → 6 351/23 (**-382/-1**) | 11 151/105 → 12 153/116 (**+1 002/+11***) | 2 774/41 → 2 774/41 (0) |
| runner | 7 900/25 → 7 516/24 (**-384/-1**) | 5 716/55 → 5 716/55 (0) | 2 305/36 → 2 305/36 (0) |
| tech-writer | 7 947/25 → 7 553/24 (**-394/-1**) | 6 743/60 → 6 743/60 (0) | 3 896/52 → 3 896/52 (0) |

`*` — reviewer's `SKILL.md` growth is **not #283's** either — it is Task #287 (reading MR discussion
threads through the server), landed in the same window, before #283 branched. Every `agents/<role>.md`
delta above (the `Token:` bullet, reduced to its `field-notes.md` §7 pointer) **is** #283's own — see
§10.4's isolation.

### 10.4 Per-role dispatch totals — the number paid on every dispatch

**Common set (§10.2) + that role's own three files — but not a literal re-sum of §10.3's own printed
columns, on either side.** §10.3's `agents/<role>.md` and `SKILL.md` columns are `core/`-tree figures
(its own column header says so — the tree that isolates #283's own edit for §10.5). Two rework rounds on
this section (MR !320) each found one half of why that matters, the same mechanism running in opposite
directions:
* **Round 1 — `before`.** `core/` is 89 B / 1 L per file lighter than `.claude/` (the `<!-- VENDORED
  from agent-core@v2.0.0 — do not edit here; open a task in agent-core -->` line `bootstrap.sh` prepends
  to a `.claude/` copy but that `core/`'s own source never carries), across both of a role's own vendored
  files — 178 B / 2 L. `before` needs the real `.claude/` session load, exactly as §7's own
  dispatched-total row already measured it ("Measured on the `.claude/` copies throughout, since those
  are what is loaded"), so the row below's `before` was **already correct**, unchanged since round 1
  (confirmed: `diff <(git show 530fad5:.claude/agents/coder.md) <(git show 530fad5:core/agents/coder.md)`
  is exactly that one header line).
* **Round 2 — `after`.** The identical header is what the next re-vendor re-adds to a role's own
  `agents/<role>.md` and `SKILL.md` too, so `after` needs the same `†` projection §10.2 now applies to
  its own vendored rows (89 B / 1 L each, restated in §10.2's own `†` footnote) — applied here to both of
  the role's own two files, on top of the common set's own already-`†`-projected after (§10.2, three
  vendored files: `manifesto.md`, `workflow.md`, `field-notes.md`). **The row below's `after` was NOT yet
  correct as of round 1** — it was raw `core/`, missing all five of those headers. The correction adds a
  constant **445 B / 5 L per role** (267 B / 3 L from the common set's own three vendored files + 89 B /
  1 L times 2 for this role's own `agents/<role>.md` and `SKILL.md`), the same five-header count for
  every role since every role's own dispatch carries exactly the same five vendored files.

This is the **"after" as projected onto the next re-vendor** (§10.1) — the number a fresh consumer, or
this repository's own next self-re-vendor, will actually pay per dispatch, warts and unrelated growth
alike; `†` marks that projection, same meaning as §10.2's own:

| role | before (B / L) | after (B / L) | Δ bytes | Δ % | Δ lines |
|---|---:|---:|---:|---:|---:|
| coder | 278 531 / 3 076 | 287 785 / 3 160 `†` | **+9 254** | **+3.3%** | +84 |
| devops | 268 724 / 2 998 | 277 953 / 3 082 `†` | **+9 229** | **+3.4%** | +84 |
| reviewer | 271 707 / 3 031 | 281 940 / 3 126 `†` | **+10 233** | **+3.8%** | +95 |
| tech-writer | 269 635 / 2 998 | 278 854 / 3 082 `†` | **+9 219** | **+3.4%** | +84 |

**Every one of the four dispatched roles this Task audits loads *more*, not less, once projected onto
the next re-vendor.** This is the honest headline number for this repository's own current state, and it
is the opposite sign from what the release-notes line and the Task's own planning estimate expected. §10.6
explains why in full; the short version is that two things unrelated to the GitLab-text cut landed in the
same window and outweigh it: `core/workflow.md` itself grew (new MCP-tool documentation from #281/#287/#288,
net larger than what the `glab`-to-tool-pointer conversion removed), and this repository's own
`project_params.md`/`workflow_overrides.md` grew from #289/#290 (unrelated features, not vendored, not
paid by any other consumer).

### 10.5 Isolating #283's own cut, against its own estimate

§10.4 mixes the cut with everything else that landed in the same window. To check #283's own estimate
(**~22-24 KB, 8-9% of a dispatched role's load — #280 §7 note 2, restated in #283's own description**)
honestly, it has to be isolated from that other work. `master` at `6616b94` (the commit immediately
before #283 merged) already contains #281/#282/#286/#287/#288/#289/#290 — every dependency #283 named —
so `git diff 6616b94 e08415a` is **exactly** #283's own change, nothing else's:

| file | `6616b94` (B/L) | `e08415a` (B/L) | Δ bytes |
|---|---:|---:|---:|
| `field-notes.md` | 37 114/438 | 22 867/273 | **-14 247** |
| `workflow.md` | 112 796/1 285 | 112 644/1 284 | -152 |
| `task-close.md` | 24 164/316 | 24 139/315 | -25 |
| `agents/coder.md` | 8 357/25 | 7 975/24 | -382 |
| `agents/devops.md` | 7 941/25 | 7 557/24 | -384 |
| `agents/qa.md` | 8 018/25 | 7 642/24 | -376 |
| `agents/reviewer.md` | 6 733/24 | 6 351/23 | -382 |
| `agents/runner.md` | 7 900/25 | 7 516/24 | -384 |
| `agents/tech-writer.md` | 7 947/25 | 7 553/24 | -394 |
| `skills/coder/SKILL.md` | 11 339/85 | 11 362/85 | +23 |

Per dispatched role (`field-notes.md` + `workflow.md` + that role's own `agents/<role>.md` + `SKILL.md`,
`project_patterns.md` untouched by #283 for every role):

| role | #283-only Δ bytes | as % of that role's §7 baseline dispatch |
|---|---:|---:|
| coder | **-14 758** | **-5.30%** |
| devops | **-14 783** | **-5.50%** |
| reviewer | **-14 781** | **-5.44%** |
| tech-writer | **-14 793** | **-5.49%** |

**The measured saving is real, but it is about two-thirds of the estimate, not the full ~8-9%, and the
divergence has a specific, identifiable cause rather than being noise.** `field-notes.md` §1-§6 was not
deleted to a bare stub — #283 replaced it with a pointer of its own ("every GitLab operation goes through
the MCP server; an operation with no tool is an escalation"), and the `field-notes.md` numstat for #283
alone is 54 insertions against 219 deletions: roughly 54 lines of new pointer/survivor text were added
back against the up-to-19 348-byte *addressable ceiling* §7 note 2 named (which already excluded the named
survivors §1.7/§2.4/§3, but did not price in replacement prose for the deleted sections). That accounts
for essentially the whole ~5 KB gap between the 19 348-byte ceiling and the 14 247 bytes actually saved
on this one file. `workflow.md`'s own conversion is close to a wash (-152 bytes) — expected, since §7's
own estimate already priced `workflow.md` as roughly neutral (the ~22-24 KB figure was built from
`field-notes.md`'s ceiling plus the `Token:` bullet alone). The `Token:` bullet itself measured
376-394 bytes removed per file (≈2 302 bytes across six files) against the ≈2 872-byte estimate — close,
modestly smaller, for the same reason: the bullet was reduced to a `field-notes.md` §7 pointer, not
deleted outright.

### 10.6 The honest negative row

**`workflow.md` was expected to stay the largest file and not shrink materially — it did neither of
those things by half-measures: it grew.** #283's own conversion of `workflow.md` was close to neutral
(§10.5: -152 bytes). What actually moved `workflow.md`'s size, in the same window, was #281 (the
boundary-vs-detector guard classification), #287 (reading MR discussion threads through the server) and
#288 (three previously-toolless operations) — all genuinely part of the same #279 MCP-completion epic
#283 depended on, adding new documented tool capability rather than removing `glab` text. Net across the
whole epic, `workflow.md` gained 8 245 bytes / 88 lines (§10.2) — it is not only still the largest file
by a wide margin, it is now **larger** than it was before any of #279 landed. The same pattern shows up
smaller-scale in `reviewer/SKILL.md` (+1 002 bytes, #287 alone — reviewer is the one role whose SKILL
gained real MCP-thread-reading content).

**Separately, and for a different reason, this repository's own `project_params.md` and
`workflow_overrides.md` grew by 11 202 and 925 bytes respectively (§10.1, §10.2) — Task #289's
`contract-check.cjs` documentation and Task #290's bootstrap `.mcp.json` wiring, neither one part of the
GitLab-text cut, and neither one shipped to any other consumer verbatim** (`project_params.md` and
`workflow_overrides.md` are project-owned; a fresh or minimal consumer's own copies would not carry this
repository's own CI-job documentation at all — `core/templates/project_params.md`, the actual seed a new
consumer starts from, moved by only +116 bytes, entirely #283's own pointer edit, §10.2). This growth is
real for *this repository's own* dispatch cost today, but it says nothing about what the cut itself did,
and nothing about what a typical consumer's `project_params.md` would do.

**Put together: the cut #283 performed did what it said it would, at about two-thirds of its own
estimated size (§10.5) — but it landed inside a release that, on net, makes this repository's own
dispatched-role load *larger*, not smaller (§10.4), because unrelated work in the same window outweighs
it.** Both facts are true at once and are not in tension: "the cut saved ~5.3-5.5% of a dispatch, close
to its own smaller-than-hoped estimate" and "a dispatch in this repository, projected onto the next
re-vendor, costs ~3.3-3.8% more than it did at the pre-epic baseline" describe the same commits from two
different, both legitimate, framings — isolated-cause vs. as-it-actually-ships. A release-notes line that
reported only the first framing would read as an advertisement; this Task's own instructions asked for
the second to be named plainly rather than left implied away, and it is: see the v2.0.0 release notes
line this Task added — recorded at the time in the since-retired `RELEASE_NOTES_v2.0.0.md` root file;
release notes now live only in the GitLab Release object (Task #581).

---

## 11. Coverage inventory — mechanically checked (Task #591)

**§1's own "53 registered tools" is exactly the failure shape this file exists to end** ("that number is
stale; it is 53" was itself already stale the moment a 54th tool shipped) — a hand-counted fact with no
standing check behind it. This section replaces the count with a set, checked by
`scripts/check-mcp-coverage-matrix-drift.cjs` on every merge-request pipeline: every tool this server
currently registers (`tooling/mcp-gitlab/tools/*.cjs`) and every script that reaches this project's own
GitLab API directly (the same real set `docs/script-api.md` block is
already mechanically checked against, `scripts/check-script-api-facts-drift.cjs`) must appear below, or
the pipeline goes red. **Adding a new tool, or a new GitLab-reaching script, without adding its own row
here is the intended failure mode, not a defect** — see that checker's own header for the full model
(DECLARED FIELDS ONLY, no prose fallback, the same discipline `ci-job-facts`/`script-api-facts` already
established).

This block answers only "does a row exist for this name" — it carries no opinion on whether the rules
elsewhere in this file (§2-§6) are actually applied by that tool, or whether a script's own declared
reason still holds; those stay the human, judgement-driven audits §6 and `script-api-facts` already are.

```mcp-coverage-facts
[
  {"kind": "tool", "name": "branch_compare"},
  {"kind": "tool", "name": "branch_create"},
  {"kind": "tool", "name": "branch_delete"},
  {"kind": "tool", "name": "branch_get"},
  {"kind": "tool", "name": "comment_post"},
  {"kind": "tool", "name": "comment_update"},
  {"kind": "tool", "name": "comments_list"},
  {"kind": "tool", "name": "handoff_accept"},
  {"kind": "tool", "name": "handoff_signal"},
  {"kind": "tool", "name": "health"},
  {"kind": "tool", "name": "item_block"},
  {"kind": "tool", "name": "item_close"},
  {"kind": "tool", "name": "item_reopen"},
  {"kind": "tool", "name": "item_unblock"},
  {"kind": "tool", "name": "item_unschedule"},
  {"kind": "tool", "name": "job_cancel"},
  {"kind": "tool", "name": "job_log"},
  {"kind": "tool", "name": "job_play"},
  {"kind": "tool", "name": "job_retry"},
  {"kind": "tool", "name": "label_add"},
  {"kind": "tool", "name": "label_create"},
  {"kind": "tool", "name": "label_events"},
  {"kind": "tool", "name": "label_remove"},
  {"kind": "tool", "name": "labels_ensure"},
  {"kind": "tool", "name": "milestone_close"},
  {"kind": "tool", "name": "milestone_create"},
  {"kind": "tool", "name": "milestone_get"},
  {"kind": "tool", "name": "milestone_items"},
  {"kind": "tool", "name": "milestone_list"},
  {"kind": "tool", "name": "milestone_update"},
  {"kind": "tool", "name": "mr_close"},
  {"kind": "tool", "name": "mr_create"},
  {"kind": "tool", "name": "mr_discussions"},
  {"kind": "tool", "name": "mr_get"},
  {"kind": "tool", "name": "mr_label_verify"},
  {"kind": "tool", "name": "mr_list"},
  {"kind": "tool", "name": "mr_merge"},
  {"kind": "tool", "name": "mr_merge_checks"},
  {"kind": "tool", "name": "mr_thread_create"},
  {"kind": "tool", "name": "mr_thread_list"},
  {"kind": "tool", "name": "mr_thread_reply"},
  {"kind": "tool", "name": "mr_thread_resolve"},
  {"kind": "tool", "name": "mr_update"},
  {"kind": "tool", "name": "park_answer"},
  {"kind": "tool", "name": "park_ask"},
  {"kind": "tool", "name": "pipeline_cancel"},
  {"kind": "tool", "name": "pipeline_get"},
  {"kind": "tool", "name": "pipeline_jobs"},
  {"kind": "tool", "name": "pipeline_list"},
  {"kind": "tool", "name": "pipeline_retry"},
  {"kind": "tool", "name": "pipeline_wait"},
  {"kind": "tool", "name": "project_settings_get"},
  {"kind": "tool", "name": "project_settings_set"},
  {"kind": "tool", "name": "protected_branch_protect"},
  {"kind": "tool", "name": "protected_branches_list"},
  {"kind": "tool", "name": "protected_tags_list"},
  {"kind": "tool", "name": "release_create"},
  {"kind": "tool", "name": "release_delete"},
  {"kind": "tool", "name": "release_get"},
  {"kind": "tool", "name": "release_list"},
  {"kind": "tool", "name": "release_plan"},
  {"kind": "tool", "name": "release_update"},
  {"kind": "tool", "name": "report_append_dispatch"},
  {"kind": "tool", "name": "report_correct_authored_text"},
  {"kind": "tool", "name": "report_correct_branch"},
  {"kind": "tool", "name": "report_correct_dispatch_entry"},
  {"kind": "tool", "name": "report_correct_mined_fields"},
  {"kind": "tool", "name": "report_finalize"},
  {"kind": "tool", "name": "report_get"},
  {"kind": "tool", "name": "report_open"},
  {"kind": "tool", "name": "report_patch_dispatch"},
  {"kind": "tool", "name": "sibling_issue_create"},
  {"kind": "tool", "name": "status_transition"},
  {"kind": "tool", "name": "tag_create"},
  {"kind": "tool", "name": "tag_delete"},
  {"kind": "tool", "name": "time_tracking_correct"},
  {"kind": "tool", "name": "time_tracking_get"},
  {"kind": "tool", "name": "variable_get"},
  {"kind": "tool", "name": "variable_list"},
  {"kind": "tool", "name": "variable_set"},
  {"kind": "tool", "name": "work_item_children"},
  {"kind": "tool", "name": "work_item_create"},
  {"kind": "tool", "name": "work_item_get"},
  {"kind": "tool", "name": "work_item_link_remove"},
  {"kind": "tool", "name": "work_item_links"},
  {"kind": "tool", "name": "work_item_list"},
  {"kind": "tool", "name": "work_item_migrate_legacy"},
  {"kind": "tool", "name": "work_item_update"},
  {"kind": "script", "path": "scripts/check-mcp-coverage-matrix-drift.cjs"},
  {"kind": "script", "path": "scripts/check-merge-gate-legs.cjs"},
  {"kind": "script", "path": "scripts/contract-check.cjs"},
  {"kind": "script", "path": "scripts/publish-release.sh"},
  {"kind": "script", "path": "tooling/apply-legacy-scalar-token-split.cjs"},
  {"kind": "script", "path": "tooling/apply-measured-token-splits.cjs"},
  {"kind": "script", "path": "tooling/apply-token-split-averages.cjs"},
  {"kind": "script", "path": "tooling/backfill-dispatch-tokens.cjs"},
  {"kind": "script", "path": "tooling/closing-keyword-guard.sh"},
  {"kind": "script", "path": "tooling/detect-timing-closed-drop.cjs"},
  {"kind": "script", "path": "tooling/fix-pipeline-kind-and-code.cjs"},
  {"kind": "script", "path": "tooling/inventory-report-gaps.cjs"},
  {"kind": "script", "path": "tooling/measure-shadowed-report-notes.cjs"},
  {"kind": "script", "path": "tooling/merge-gate-legs.sh"},
  {"kind": "script", "path": "tooling/milestone-reconcile-adoption.sh"},
  {"kind": "script", "path": "tooling/milestone-reconcile.sh"},
  {"kind": "script", "path": "tooling/pipeline-wait.sh"},
  {"kind": "script", "path": "tooling/post-mr-note.sh"},
  {"kind": "script", "path": "tooling/provision-identities.sh"},
  {"kind": "script", "path": "tooling/provision-tracker.sh"},
  {"kind": "script", "path": "tooling/remine-report-fields.cjs"},
  {"kind": "script", "path": "tooling/report-completeness-oracle.cjs"},
  {"kind": "script", "path": "tooling/report-schema-normalize.cjs"},
  {"kind": "script", "path": "tooling/restore-missing-dispatches.cjs"},
  {"kind": "script", "path": "tooling/sync-instructions.sh"}
]
```

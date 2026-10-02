# GitLab Field Lessons — Retired `glab`/`curl` Shell Mechanics

**Unmaintained. Not extended. Not loaded by any agent.** This file is a `docs/` document — `docs/` is
never vendored and no role's context includes it. It exists only as a human/CI escape hatch: the
concrete `glab`/REST/GraphQL mechanics that used to live in `core/field-notes.md` §1-§6 before the
MCP-only switch (#279/#283), for the case where the MCP server genuinely is not reachable — a human at
a bare terminal, an incident-response shell outside Claude Code, or a CI pipeline stage that has no
role identity of its own. **A dispatched agent never reads this file and never needs to**: every
GitLab operation it performs goes through `tooling/mcp-gitlab/` (`docs/mcp-gitlab.md`), and an
operation with no matching tool is an escalation, never grounds to reach for the recipes below.

Nothing here is re-verified against a live instance going forward. It is frozen at the shape these
mechanics had when they were cut out of the agent-loaded instruction set; a future GitLab upgrade or
`glab` release can silently invalidate any of it without this file being updated to say so.

---

## GitLab work items (Issues/Tasks) via GraphQL

* **Tasks are GraphQL-only.** The REST issues API cannot create or move a work item of type Task
  ("Moving 'Task' is not supported") — use GraphQL `workItemCreate` (`workItemTypeId`, `hierarchyWidget:
  {parentId: "gid://gitlab/WorkItem/<n>"}` to set the parent, where `<n>` is the global id of the
  **parent work item** — NOT its iid, and NOT `gid://gitlab/Issue/<n>`; a wrong prefix is rejected as
  "not a valid Global ID". Get `<n>` from the same `workItems(iids:[...])` query mentioned below). Once
  created, a Task is addressable via REST
  `projects/:id/issues/<iid>` for everything else (labels, close, notes) — iids share the issue
  sequence.
* **Work-item type IDs are per-instance — never hardcode one copied from another instance/session.**
  Query `project(fullPath:"..."){workItemTypes{nodes{id name}}}` and re-verify if unsure.
* **`glab api graphql --input file.json` is broken** — the server receives an empty query
  ("Unexpected end of document"). Use `-f query=<query text>` instead.
* **GraphQL variables passed via `-f` must be scalars only.** Arrays/objects cannot be passed as
  variables this way — inline-build the list/object directly in the query text (e.g.
  `labelIds:[$l1,$l2]`, `iids:[$iid]` with `$iid:String!`).
* **List a parent's child Tasks via the hierarchy widget, not REST links.** REST
  `issues/<iid>/links` returns only `RELATED` links, never hierarchy children. Use
  `workItems(iids:[...]){nodes{widgets{...on WorkItemWidgetHierarchy{children{nodes{iid state title}}}}}}`.
* **Labels: additive-only, always.** Mutate with `-f "add_labels=..."` / `-f "remove_labels=..."` (REST
  PUT) or the equivalent additive GraphQL. NEVER a full-set `labels=` replacement (REST `labels=` field
  or a GraphQL mutation setting `labelIds` wholesale) — it silently clobbers every other label already
  on the item, including ones you didn't mean to touch.
* **REST `PUT --input body.json` silently no-ops.** The call returns success but the description/labels
  are not applied — confirmed only by re-fetching. Use scalar `-f`/`-F` fields instead (see below for
  the non-ASCII case).

(The one durable consequence of this family — deleting a project label anonymizes its history, renaming
rewrites it live — is not a shell recipe and did not move here: it still lives in
`core/field-notes.md` §1.)

## Non-ASCII / multiline content over `glab`

* **Prefer a POSIX shell (e.g. the Bash tool) over PowerShell for tracker mutations.** PowerShell's
  native-arg handling breaks multiline values — a description with newlines splits into several argv
  entries, so glab reports "Accepts 1 arg(s), received N".
* **`-f field=$VAR` mangles non-ASCII content (double-encode) in ANY shell, including the Bash tool —
  this is not a PowerShell-only trap.** Only short UTF-8 text inlined *directly* into the `-f
  query='...'` document text (a title, a short GraphQL doc string typed straight into the query)
  survives in a POSIX shell; a body substituted through a variable or `$(cat file)` does not, and
  mangles the same way in either shell.
* **Large or non-ASCII bodies (e.g. non-English descriptions): write to a UTF-8 no-BOM file and pass
  `-F field=@path/to/file`.** This bypasses shell tokenization entirely, in either shell, and is the
  only reliable path once the body is large or non-ASCII. Verify success by re-fetching and decoding
  explicitly as UTF-8 — a "successful" mutation can still have mangled the text.
* **A CLI-output display artifact is not a storage bug.** Piping `glab` JSON output through a
  Windows-locale text pipeline can show mojibake in the terminal while the stored value is perfectly
  correct — verify with a direct, correctly-decoded re-fetch before "fixing" anything.
* **PowerShell native-arg quoting inside a `-f`/`-F` value:** inline double-quotes can silently break
  argument tokenization; pre-assign any dotted/complex expression (`$it.l`) to a plain scalar variable
  first — a bareword `-f l=$it.l` expands only `$it` and appends the literal `.l`.

(The partial-mojibake repair rule — never blanket-repair a whole string with one round-trip — is lore,
not a `glab` mechanic, and did not move here: it now lives in the `mojibake-roundtrip` row of `tooling/hooks/after-command-hints.cjs`.)

## Inline (positioned) MR discussion threads — the proven byte-safe recipe

**`glab api -f "position[...]=..."` on the MR discussions endpoint does NOT error** — it silently posts
a plain, unpositioned note instead of an inline DiffNote. For a real inline thread anchored to a diff
line, POST with `curl` (or an equivalent client that sends a real nested JSON body) with a properly
nested `position` object (`position_type`, `base_sha`/`head_sha`/`start_sha` from the MR's `diff_refs`,
`new_path`, `new_line`). Verify the created note's type is DiffNote. Plain (unpositioned) threads via
`glab api -f` are fine for file-level findings; resolving an existing thread
(`PUT .../discussions/<id>?resolved=true`) works fine either way.

The proven recipe is implemented in `tooling/post-mr-note.sh` — use that, or if implementing your own,
adhere to its five invariants:

1. **Body lives in a UTF-8 no-BOM file, never built inline.** It must not contain a NUL byte (0x00):
   a POSIX shell cannot carry a NUL byte through command substitution unchanged — it is silently
   dropped, splicing what follows it onto what precedes it with no trace. A body containing NUL is
   rejected up front with ERROR + exit; it is not a use case worth supporting.
2. **Body is normalized to LF before it is used to build EITHER the request payload or the post-verify
   comparison baseline.** Every CR byte is stripped — the CR half of a CRLF line ending, and any bare
   CR elsewhere alike — using a byte-oriented tool (e.g. `tr`), never awk's own line-splitting. Awk
   reads a file in text mode on Windows and silently drops CR bytes before the script body even runs,
   which would make a CRLF body compare "equal" to a version awk had already mangled — a vacuous pass.
   Normalizing up front, the same way on every platform, means the bytes actually sent and the bytes
   compared against are always the same ones.
3. **Bytes reach the API without crossing an implicit-encoding boundary.** The whole JSON request body
   (including the body field and the position object) is written to a file and sent with `curl
   --data-binary @file`, never interpolated into a curl argument. Escaping is done byte-wise so a
   multi-byte UTF-8 sequence's continuation bytes — none of which can collide with the ASCII bytes
   being escaped — pass through unchanged. EVERY C0 control byte (0x00-0x1F) the body still contains
   is escaped: backslash/quote/tab/backspace/form-feed/CR use their short JSON form, every other C0
   byte uses \u00XX. A hand-built JSON string left with a raw, unescaped control byte is invalid per
   RFC 8259 and produces a real HTTP 400.
4. **MANDATORY post-verify — not optional, and a 201/200 alone is not enough.** The created note is
   re-fetched by id and its stored body is compared byte-for-byte to the normalized (invariant 2)
   source, after accounting for EXACTLY these two server-side transformations and nothing else:
   GitLab strips **ALL of the body's trailing newlines** (not only one), and strips **every CR byte
   anywhere in the body** (not only ones adjacent to trailing whitespace). Because invariant 2 already
   normalizes the body to LF before anything is sent, the second transformation never actually removes
   anything in correct traffic — but it is still what GitLab does, so the comparison accounts for it.
   A mismatch reports what differed and exits non-zero; the assertion never passes silently by
   loosening the comparison into a substring match. A stored body that comes back readable via
   `stored.encode("cp1251").decode("utf-8")` was mis-decoded on the write path — that reversibility
   identifies this defect class rather than being coincidence, and such a body always fails the
   post-verify.
5. **When an inline anchor was requested, the created note's `type` is asserted to be `DiffNote`.** A
   plain unpositioned note (`type: null`) would mean the anchor was silently dropped.

**Replying into an existing discussion** (`POST .../discussions/<id>/notes`, instead of creating a new
top-level one) reuses invariants 1-4 unchanged — same body-from-file, LF normalization, byte-wise
escaping and mandatory post-verify. The payload is `{"body":"..."}` with no `position` object, and
invariant 5's `DiffNote` assertion does not apply to a reply and must not fire for it — a reply is
never anchored on its own, only the discussion it replies into can be.

Use `tooling/post-mr-note.sh` with the interface documented in its own usage block; do not restate
those flags here — the script's own usage block is their single source.

## Merging & closing

* **The MR's REST `blocking_discussions_resolved` is truthful only where the project requires all
  threads resolved before merge (`only_allow_merge_if_all_discussions_are_resolved`); with that setting
  off — the default — it is unconditionally `true`, however many threads are open.** Nothing errors: a
  plausible `true` in an ordinary 200 — the merge gate's "zero unresolved threads" leg passes silently,
  the finding is lost. Unless that setting is on, count the threads: the discussions list
  (`GET projects/:id/merge_requests/:iid/discussions` — open while any note has `resolvable: true` and
  `resolved: false`), or GraphQL `resolvedDiscussionsCount` vs `resolvableDiscussionsCount`. Both count
  threads, so neither depends on the setting. `mergeable` is no substitute: same predicate, plus `false`
  on drafts and non-`opened` MRs.
* **The merge endpoint requires an explicit `sha=` on this GitLab CE** (a plain merge call alone fails
  with "SHA must be provided"): `PUT projects/:id/merge_requests/:iid/merge -f sha=<full 40-char head
  sha>` — a short prefix is rejected ("SHA does not match HEAD"); read the full sha from the MR's own
  `sha` field.
* **If the project/MR is configured to remove the source branch on merge** (`should_remove_source_branch`
  / "Delete source branch when merge request is accepted" — commonly the default, but a per-project/MR
  setting, not a GitLab CE invariant), GitLab deletes the remote branch itself: do not also try
  `git push origin --delete`, it will fail with "remote ref does not exist". Check the flag/remote-branch
  state after merging rather than assuming either way; the local branch always needs its own cleanup.
* **A closing keyword ("Closes #N", "Fixes #N", "Resolves #N", "Implements #N") auto-closes whatever item it names —
  not necessarily the Task the branch itself belongs to — the instant that wording lands on the
  default branch, through EITHER of two channels GitLab scans independently: the MR itself (its title
  and description together) and the messages of the commits it merges onto that branch.** Reference
  every tracker item as plain `#N` everywhere — the MR title, its description, and every commit message
  alike; treat closing as a deliberate, separate action. (This same rule is stated in full, and kept
  current, in `core/workflow.md` §6 — it is agent-loaded there because it is behavioural, not a `glab`
  mechanic.)

## `glab`/token/identity discipline — the retired shell-mechanic half

* **`glab` resolves its target GitLab host from the git remote of the current working directory.**
  Running any `glab` command from outside the repo working copy (e.g. after changing to a scratch
  directory) silently falls back to whatever default/reserve host is configured — symptoms look like a
  token/permission problem (404s, generic "no permission" GraphQL errors) even though identity checks
  can still pass against the intended host from the correct directory. On any unexpected 404/permission
  error, check the working directory first; reference a scratch file by absolute path rather than
  changing into it.
* **`GITLAB_TOKEN` does not persist between separate tool-call invocations of a shell** (each call is a
  fresh shell/process in this environment). A session that exports the token once "at the start" will
  silently fall through to whatever identity is in the shared glab config on every later call. Export
  or read the token inline, in the same invocation as the mutating call, and verify attribution
  (author / resolved_by) after any mutation whose identity matters.
* **Managing a project's CI/CD variables needs a project role above Developer — and the API gives no
  hint why.** Both `GET` and `POST projects/:id/variables` return a bare `403 Forbidden` for an identity
  provisioned at Developer, on read and write alike; nothing in the response names the role level as the
  cause, so it reads like a generic permission failure rather than an RBAC floor. Measured: `403` at
  Developer, success at project role 50 — no level in between was exercised, so "above Developer" is the
  measured floor, not a specific one. GitLab's own documentation names **Maintainer** as the minimum
  role for CI/CD variables — cite that as documented, not as independently confirmed here. The token's
  scope does not change any of this: `api` does not grant the operation, because GitLab gates this
  endpoint by project role, not by token scope. (An MCP-adopted project rewrites this bare `403` to name
  the real cause instead of leaving it to be rediscovered — `context.cjs`'s `withPermissionFloorHint`,
  `tooling/mcp-gitlab/tools/variable-*.cjs`.)

(The two behavioural rules that outlive `glab` entirely — never mutate the shared user-global `glab`
config, and a permission floor is an escalation rather than grounds to borrow a stronger identity — did
not move here: they still live in `core/field-notes.md` §6, because they bind a human/CI use of `glab`
just as much as they used to bind an agent's.)

## The agent-def `Token:` step (retired, pre-#283)

Before the MCP-only switch, each of the six `core/agents/<role>.md` files carried a step reading
roughly:

> Export it inline as `GITLAB_TOKEN`, in the same shell invocation as each `glab`/`git` call (env vars
> do not persist across separate tool calls) — read from `$SECRETS_DIR/<role>.pat`
> (`field-notes.md` §7's `git`-resolved `SECRETS_DIR`, never a worktree-local copy), e.g.
> `GITLAB_TOKEN=$(cat "$SECRETS_DIR/<role>.pat") glab ...`. Never run `glab auth login` /
> `glab config set token` — env `GITLAB_TOKEN` only (the glab config is shared user-global state).

This step is gone from every agent-def as of #283: the MCP server resolves and reads its own PAT
(`tooling/mcp-gitlab/gitlab.cjs`'s `readPatFileInternal()`), so no role composes a token in the shell
any more. The recipe above remains correct for a human operating `glab` at a terminal outside Claude
Code, or for a script that has not adopted the MCP server.

## Label mutation via `glab` — the human/CI escape hatch

`core/workflow.md` §3 states the MCP-only rule for agents; a human at a bare terminal (or an agent in
an external shell outside Claude Code's session, where the MCP tools are not registered) can still
mutate a label set with:

```
glab issue update <iid> --label "<name>"
glab issue update <iid> --unlabel "<name>"
```

— additive/subtractive flags only, never `glab api --method PUT ... -f "labels=..."` (a full-set
replacement, which clobbers every other label already on the item). Where a project has adopted
`gitlab-fence.cjs`, this path is denied outright for an agent inside Claude Code's session regardless of
context — it exists to make this escape hatch inaccessible to a dispatched role, not to discourage it
softly.

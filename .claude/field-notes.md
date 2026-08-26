<!-- VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core -->
# Field Notes — GitLab CE + `glab` CLI + Claude Code Mechanics

Portable, cross-stack mechanics for operating this GitLab CE + `glab` CLI + Claude Code toolchain —
not project facts. When an agent is dispatched into a Claude Code session, it uses the MCP server
(`tooling/mcp-gitlab/`, `docs/mcp-gitlab.md`) for all GitLab operations; the shell-based mechanics
below are for humans at a terminal and for CI pipelines outside the MCP infrastructure. Every consumer
of this stack re-learns the same handful of silent traps (wrong API shape returns 200 but does nothing,
shell quoting eats a subject line, a shared credential file gets clobbered by a parallel session); this
file exists so nobody re-learns them per project. It is a mandatory read before any terminal-based
tracker mutation or git/glab CLI operation, or the first potentially long-running or filesystem-wide
shell command of a session (manifesto.md §9, the field-notes read gate) — read it once per session, not
once per call.

Project facts (hosts, project ids, label ids, module names) never belong here — they live in each
consumer's own docs. Everything below is true regardless of which project you are working in.

## 1. GitLab work items (Issues/Tasks) via GraphQL

**For agents dispatched into a session:** All of the mechanics below — GraphQL-only creation, hierarchy
widget reads, `workItemCreate` details, label-mutation ordering — are handled by the MCP tools
(**`work_item_create`**, **`work_item_update`**, **`work_item_children`**, **`item_close`**,
**`label_add`**/**`label_remove`**, **`labels_ensure`**, **`status_transition`**). A role in Claude
Code never reads these section's command-line details — it uses the tools instead. The bullets below
explain why the server handles these operations the way it does, for understanding and for humans
operating at a terminal outside the session.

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
* **Deleting a project label anonymizes its entire history — renaming it rewrites that history live.**
  A label's `resource_label_events` rows survive the label's own deletion, but each row's `label` object
  becomes `null`: the name is gone from every past add/remove event, so anything that mines history by
  matching on label name silently stops finding those events. The reference is live, not a snapshot, so
  renaming a label likewise changes what its historical events display, retroactively. Verified
  empirically on this GitLab CE instance.
* **REST `PUT --input body.json` silently no-ops.** The call returns success but the description/labels
  are not applied — confirmed only by re-fetching. Use scalar `-f`/`-F` fields instead (see below for
  the non-ASCII case).

## 2. Non-ASCII / multiline content over `glab`

**For agents dispatched into a session:** Content passed to MCP tools is handled through the tool's own
input schema and is **guaranteed byte-safe** — the MCP server itself (**`mr_thread_create`**,
**`comment_post`**, **`mr_update`**, etc.) manages the encoding boundaries and verifications this
section describes. A dispatched role never assembles a `-f` argument or manages a body file; it simply
calls the tool with the text it has. The bullets below explain the shell-level traps a human at a
terminal must navigate, and why the MCP layer eliminates them.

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
  explicitly as UTF-8 (see the Python trap below) — a "successful" mutation can still have mangled the
  text.
* **A body can be partially mojibake.** Never blanket-repair a whole string with a single encoding
  round-trip if only part of it went through a broken path — a genuine em-dash or other UTF-8-only
  character will corrupt on a full-string cp1251 round-trip. Repair line-by-line with a try/except
  fallback that leaves already-clean lines untouched.
* **A CLI-output display artifact is not a storage bug.** Piping `glab` JSON output through a
  Windows-locale text pipeline (see section 3) can show mojibake in the terminal while the stored value
  is perfectly correct — verify with a direct, correctly-decoded re-fetch before "fixing" anything.

## 3. Windows/PowerShell CLI quoting & encoding traps

* **PowerShell native-arg quoting:** inline double-quotes inside a `-f`/`-F` value can silently break
  argument tokenization; pre-assign any dotted/complex expression (`$it.l`) to a plain scalar variable
  first — a bareword `-f l=$it.l` expands only `$it` and appends the literal `.l`. `Out-File -Encoding
  utf8` writes a BOM that breaks JSON parsing — write UTF-8 text with an explicit no-BOM encoding API
  instead.
* **`curl | python -c "json.load(sys.stdin)"` on Windows decodes/encodes using the locale codepage
  (commonly cp1251), silently mangling non-ASCII text**, and can give false negatives on
  containment/mojibake checks (a clean value reads back as "corrupt", or vice versa). Do any
  read-modify-write of non-ASCII API content inside one `PYTHONUTF8=1 python` script using `urllib`
  with explicit UTF-8 encode/decode and UTF-8 file opens — no shell pipe between curl and python. After
  writing, fetch back and assert the content survived.
* **A `python -c "..."` inside double quotes in a POSIX shell lets the shell eat backtick
  command-substitution syntax** — a body containing Markdown code spans can silently lose chunks while
  the command still reports success. Write the script to a file and run it, don't inline it.

## 4. Inline (positioned) MR discussion threads — the proven byte-safe recipe

**For agents dispatched into a session:** MR discussion threads are created, replied to, and resolved
via the MCP tools (**`mr_thread_create`**, **`mr_thread_reply`**, **`mr_thread_resolve`**). These tools
REPLACE the shell mechanics below entirely — they handle positioning, the byte-safety invariants this
section describes, and the DiffNote type verification that the shell path struggles with. An agent never
reads the details below; it calls the tool. For human operations outside Claude Code, or for CI pipelines
not using the MCP path, the mechanics here document what goes wrong and how to do it correctly.

The shell-level story (kept for humans and historical context): **`glab api -f "position[...]=..."` on
the MR discussions endpoint does NOT error — it silently posts a plain, unpositioned note instead of an
inline DiffNote.** For a real inline thread anchored to a diff line, POST with `curl` (or an equivalent
client that sends a real nested JSON body) with a properly nested `position` object (`position_type`,
`base_sha`/`head_sha`/`start_sha` from the MR's `diff_refs`, `new_path`, `new_line`). Verify the
created note's type is DiffNote. Plain (unpositioned) threads via `glab api -f` are fine for
file-level findings; resolving an existing thread (`PUT .../discussions/<id>?resolved=true`) works fine
either way.

* **A note body can be silently corrupted on the way in — an implicit-encoding boundary the caller
  never sees — while the API still answers 201 Created.** This happens in the shell/argv layer, not
  the HTTP layer: a body built inline in a shell argument or passed through a process boundary without
  explicit byte-level discipline can lose content or gain mojibake, and a `201` response is never
  evidence the reviewer's or QA's words actually reached the human they were written for. For humans
  operating at a terminal (outside Claude Code), the proven recipe is implemented in
  `tooling/post-mr-note.sh` — use that, or if implementing your own, adhere to its five invariants:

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
     identifies this defect class (write-side twin of the read-side trap in §3) rather than being
     coincidence, and such a body always fails the post-verify.

  5. **When an inline anchor was requested, the created note's `type` is asserted to be `DiffNote`.** A
     plain unpositioned note (`type: null`) would mean the anchor was silently dropped.

  **Replying into an existing discussion** (`POST .../discussions/<id>/notes`, instead of creating a new
  top-level one) reuses invariants 1-4 unchanged — same body-from-file, LF normalization, byte-wise
  escaping and mandatory post-verify. The payload is `{"body":"..."}` with no `position` object, and
  invariant 5's `DiffNote` assertion does not apply to a reply and must not fire for it — a reply is
  never anchored on its own, only the discussion it replies into can be.

  For humans and CI (outside Claude Code's session), use `tooling/post-mr-note.sh` with the interface
  documented in its usage block; do not restate those flags here — the script's own usage block is their
  single source. A consumer's own documentation should reference the script by name and version (a
  vendored `tooling/` file) rather than pasting a skeleton that drifts. **Agents dispatched into a
  session MUST use the MCP tools instead** — they are the only path where the shell/encoding hazards
  this section describes are eliminated by design.

## 5. Merging & closing

**For agents dispatched into a session:** Merging is handled by the MCP tool **`mr_merge`**, which
manages the SHA requirement and the merge gate details this section describes. The bullets below explain
the MR merge mechanics for humans and CI operating at a terminal outside the session infrastructure.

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
  and description together) and the messages of the commits it merges onto that branch. GitLab
  computes the closing references from those two channels independently of each other and of whatever
  text ends up composed into the merge commit itself; the `%{issues}` placeholder in the merge-commit
  message template only *displays* references already found this way — it is not the channel through
  which closing happens. A closing keyword copied into a commit message closes its target exactly as
  readily as one left in the MR title or description — before any orderly close procedure (final
  report, label cleanup, roll-up) can run. Reference every tracker item as plain `#N` (or "Part of #N")
  everywhere — the MR title, its description, and every commit message alike; treat closing as a
  deliberate, separate action.

## 6. `glab`/token/identity discipline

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
* **`glab auth login` / `glab config set token` are destructive to every other concurrent session.**
  The glab config file is user-global, shared machine state — it is NOT scoped to a repo checkout or a
  worktree. Writing it from one session silently swaps the identity every other concurrent session's
  glab calls run under, including an orchestrating session that assumes it is still itself. Authenticate
  exclusively via an inline `GITLAB_TOKEN` env var; never mutate the shared config from an
  automated/dispatched session.
* **Managing a project's CI/CD variables needs a project role above Developer — and the API gives no
  hint why.** Both `GET` and `POST projects/:id/variables` return a bare `403 Forbidden` for an identity
  provisioned at Developer, on read and write alike; nothing in the response names the role level as the
  cause, so it reads like a generic permission failure rather than an RBAC floor. Measured: `403` at
  Developer, success at project role 50 — no level in between was exercised, so "above Developer" is the
  measured floor, not a specific one. GitLab's own documentation names **Maintainer** as the minimum
  role for CI/CD variables — cite that as documented, not as independently confirmed here. The token's
  scope does not change any of this: `api` does not grant the operation, because GitLab gates this
  endpoint by project role, not by token scope. Hitting this floor is a permission floor, not a missing
  credential: a dispatched role escalates instead of reaching for a stronger token (`agents/*.md`, the
  identity fail-stop step).

## 7. Git identity & workdir isolation across parallel/dispatched sessions

* **A linked git worktree (and any shared checkout) has one `.git/config`.** `git config
  user.name`/`user.email` without `--global`, and `git remote set-url`, both write that single shared
  file, not a per-worktree or per-invocation one — with parallel dispatched sessions the last writer
  wins, silently misattributing earlier commits or repointing pushes onto the wrong credential.
  Standing rule: never `git config user.*` and never `git remote set-url` in a shared checkout or
  linked worktree. Identity and the push credential go inline, per invocation, instead — export
  `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL` in the same shell
  invocation as each `git commit`.
* **Never put the token on the `git push` command line, in ANY form — not a bare credentialed URL
  (`git push http://<user>:<token>@<host>/<path>.git <branch>`), and not a `pushurl` carrying it either
  (`git -c remote.origin.pushurl='http://<user>:<token>@<host>/<path>.git' push origin <branch>`).**
  Either form puts the literal token in the session transcript and in the machine's process list,
  where any other process on the host can read it (`ps`) — and the bare-URL form has a second, older
  defect on top: it sends the commits but does not update the `origin/<branch>` remote-tracking ref,
  since no named remote maps an anonymous URL, so `git status -sb` keeps reporting `[ahead N]` after a
  successful push. Route the push through a **read-only git credential helper**
  (`tooling/git-credential-agent.sh`) instead: it answers git's own `get` protocol on stdin/stdout by
  reading the acting role's PAT file directly, and refuses `store`/`erase` outright (it is a view onto
  an existing secret, never a credential manager) — the token never appears as a command-line argument
  anywhere, on this process or its parent, because it is read from a file, not passed as one:
  `git -c credential.helper= -c credential.helper='!"<absolute-path-to>/tooling/git-credential-agent.sh"
  "<host>[:<port>]" "<pat-file>"' push origin <branch>` — this still pushes through the named `origin`
  remote (tracking ref updates, status reads clean) while writing nothing to `.git/config`; the `-c`
  values live only for that one process. The helper also refuses to answer for any host other than the
  one it was invoked for, so a `credential.helper` entry that ends up applying more broadly than
  intended can never leak the token to an unrelated remote.
* **A pre-existing `credential.helper` can still intercept the request before this one runs, and
  answer with its own stored credential instead**, making the push above fail with
  `HTTP Basic: Access denied` even though the token is valid. The symptom is misleading: it reads
  exactly like a bad or expired token, so the natural next moves — re-check the token, re-read the PAT
  file, suspect the role's permissions — all cost time and change nothing, because none of them is the
  cause. The actual cause is a credential helper (Git Credential Manager is the common case on a
  Git-for-Windows install, but any pre-existing `credential.helper` entry can do it) answering first.
  The leading `-c credential.helper=` in the invocation above is exactly the fix — it resets whatever
  helper list is already configured before the second `-c` installs ours as the only entry for that one
  process, writing nothing to any config either way.
* **More than one repo-writing session sharing a single (non-worktree) working copy will collide** —
  the checked-out branch and uncommitted edits of one session can be clobbered by another. Isolate each
  concurrent repo-writing session with its own worktree, or serialize the dispatches; a single
  repo-writing session at a time needs no isolation. This applies to any orchestrating session's own
  git operations too — don't switch branches or stash in a shared working copy while a dispatched
  session is actively using it.
* **A linked worktree is a fresh checkout: the repository's git-ignored files are NOT in it.** `git
  worktree add` materializes tracked content only, so everything deliberately kept out of version
  control — credential/token files, the local agent configuration, caches — is simply absent from the
  new directory. Whoever creates the worktree copies the git-ignored files the dispatched roles read
  into it **before** dispatching anything; which files those are is a project fact, recorded in
  `project_params.md`. **The PAT file(s) under `secrets/gitlab/` are the one deliberate exception** — see
  the next bullet: a role resolves its own credential itself, from `git`, and needs nothing copied in
  for that specifically.
* **A role dispatched into a linked worktree needs no PAT file copied into it — resolve the secrets
  directory itself, from `git`, instead of assuming a worktree-local copy.** `git rev-parse
  --path-format=absolute --git-common-dir` names the SAME `.git` directory from the main checkout and
  from every worktree linked to it alike (verified empirically: it equals `--git-dir` in the main
  checkout, and still resolves to the main checkout's own `.git` — never the worktree's private
  `.git/worktrees/<name>` administrative area — from a linked one) — its parent is therefore always the
  main checkout's own root, one `dirname` away, regardless of which one the current process's own
  working directory happens to be. Compute it once:
  `SECRETS_DIR="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/secrets/gitlab"`,
  then use `$SECRETS_DIR/<role>.pat` (falling back to `$SECRETS_DIR/agent.pat` per the two identity
  shapes) — but ONLY inside a command already headed by `git` or `glab` (see the next bullet for why that
  restriction is load-bearing, not stylistic). A GitLab MCP server built on this project's own
  `tooling/mcp-gitlab/` conventions resolves the identical fallback automatically on the READ side (its
  own `createClient()`), so nothing needs to be composed by hand there at all — this bullet is about the
  shell/`git` side specifically, the one a role's own agent-def still composes by hand for `git push` and
  (where no MCP server is adopted at all) for `glab`.
* **`$SECRETS_DIR` is safe in this project's own two documented uses ONLY because each keeps it inside a
  command a project's own fence (`gitlab-fence.cjs`, where adopted) already trusts wholesale — never
  because the fence itself understands the variable.** That fence's secrets-path filter is a textual
  match against `.claude/secrets` in a command's own tokens, with **no shell-variable expansion** — a
  documented limit of the hook itself, not something specific to this recipe. A LITERAL path reference
  (`cat .claude/secrets/gitlab/coder.pat`) is denied outright; a reference that only exists after
  expanding a shell variable is invisible to it. Verified empirically, directly against
  `tooling/hooks/gitlab-fence.cjs`: once `SECRETS_DIR` has been assigned (a bare `NAME=value` assignment
  is itself allowed — there is no command to check yet), a **bare, standalone**
  `cat "$SECRETS_DIR/coder.pat"` — no `git`, no `glab` in the same segment — is **allowed** and prints the
  token straight into the session transcript; the same command written with the literal path instead is
  denied. This project's two actually-documented uses never do that: a role's own agent-def "Push
  credential" step embeds `<pat-file>` as one argument of a `-c credential.helper=...` value inside a
  command whose resolved command word is `git` — the fence's one carve-out, which exempts the WHOLE
  command, including every argument token, regardless of what any of them name; that same agent-def's
  "Token" step embeds the identical resolution inside a command whose resolved command word is `glab` —
  denied outright, unconditionally, by that command word alone, regardless of any preceding assignment or
  argument, so that step's own example can never actually execute once a fence is armed in the first
  place. **The restriction that
  keeps both safe is discipline, not fence coverage: never read `$SECRETS_DIR/<role>.pat` (or reference it
  at all) as a command whose own resolved command word is anything other than `git`/`glab` — and never in
  a THIRD, otherwise-unrelated command sharing the same Bash tool call as either of those two.** A future
  third use of this variable that is not itself headed by `git` or `glab` would reproduce the exact bypass
  just described; there is no way to add one safely without that restriction, and no fence-side fix closes
  it (matching variable expansion in a heuristic guard is undecidable in general, not merely unimplemented
  here).

## 8. Commit-message mechanics (Bash tool)

* **A PowerShell-style here-string passed as a commit message through a POSIX Bash tool fails
  silently**: the POSIX shell does not parse that syntax, so stray marker characters become the commit
  subject and the real text is demoted into the body — the commit succeeds and the diff is correct, so
  nothing looks wrong until the log is inspected.
* **Feeding the message via stdin/heredoc (`-F -`) can also fail** in this environment ("could not read
  file '-'", exit 129) — unreliable, don't rely on it.
* **Reliable path: write the message to a real file and use `git commit -F <file>`** (same for
  `--amend -F <file>` / `git merge -F <file>`). Verify with `git log -1 --format=%s` before pushing —
  the only moment a wrong subject is still cheap to fix, since a pushed commit needs an amend plus a
  force-push, which is its own gated action.

## 9. CI-wait & notification discipline

* **Lead any pipeline-related message with an explicit status marker** (e.g. "running" / "green" /
  "red: job X failed") and the live pipeline/MR URL, so the human can watch independently rather than
  waiting on a silent poll.
* **Re-read the tracker/pipeline state on every wake, not from session memory** — it is the source of
  truth, and a long wait may span compaction or an interleaved message.
* **A push/desktop notification signaling "done" or "parked" is the LAST action of a turn** — after
  every follow-up step (report text, cleanup) is already complete, never before. A notification that
  fires before the work it announces is actually finished defeats its own purpose.

## 10. Git-Bash `find /` on a Windows host — unbounded registry walk, orphaned handles

* **`find /` cannot reach a project file at all — it is not merely slow, it searches the wrong tree.**
  In Git Bash (MSYS), `/` is the Git installation root (`C:\Program Files\Git`); each drive is a
  *mount-table* entry (`C: on /c`, `G: on /g`), not a child of `/` — `ls -la /` never lists them. A
  search rooted at `/` cannot descend into `/c/...` regardless of how long it is left running.
* **`/` also contains `/proc/registry`, `/proc/registry32` and `/proc/registry64` — three full mirrors
  of the Windows registry**, including the synthetic `HKEY_PERFORMANCE_DATA`, which is generated on
  read and effectively unbounded. `find` descends into them and does not terminate on its own.
* **Every registry key `find` opens along the way is a kernel handle held in paged pool, not
  user-mode memory.** That is why the leak shows against no process in Task Manager and reads as
  "Windows lost 8 GB" — the per-process accounting a human normally checks never covers paged-pool
  kernel handles.
* **The orphan half: ending a Claude Code session from the IntelliJ IDEA plugin's UI does not
  terminate the process tree it spawned.** The parent shell exits; `find` does not. The runaway
  process is then invisible to the plugin — its session may already have been closed hours earlier —
  and keeps running, and leaking, until something else kills it or the host reboots.
* **Measured, maintainer's machine, 2026-08-18, Windows 11, 32 GB RAM, 32 logical cores:** seven
  orphaned `find.exe`, launched between 13:24 and 18:07, all with dead parents — 30,870,379 handles
  held, `\Memory\Pool Paged Bytes` at 9.85 GB, 1.9 GB free physical memory, six of 32 cores pinned at
  100%, 17.2 cumulative CPU-hours (oldest process: 4.8 CPU-hours). After killing them: paged pool
  1.11 GB, free physical memory 6.2 GB, zero cores pinned. **The trap recurs — it is not a one-off
  episode:** later the same day, around 19:00, while this entry was being planned, four further
  orphaned `find.exe` were found and killed on the same machine — 2.85 million handles between them;
  paged pool went from 1.82 GB to 1.25 GB and free physical memory returned to 7.2 GB.
* **Replacement:** scope the path explicitly (`/c/dev/...`, never a bare `/`); prefer `rg --files` or
  the harness's own Glob/Grep tools over `find` for file lookup; bound anything that can still run
  long with `timeout`.
* **Diagnostic (after the fact):** `Get-CimInstance Win32_Process -Filter "Name='find.exe'"`, compare
  each result's `ParentProcessId` against the live process list, and kill every one whose parent
  process no longer exists.

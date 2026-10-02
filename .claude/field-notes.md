<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->
# Field Notes — GitLab, Git & Claude Code Mechanics

Portable, cross-stack mechanics for this GitLab + git + Claude Code toolchain — not project facts.
A role reaches GitLab one of two ways, never a third improvised one: through the MCP server
(`tooling/mcp-gitlab/`, `docs/mcp-gitlab.md`) for anything it composes itself, or by running one of a
project's own small, explicitly declared set of scripts that reach GitLab on their own account
(`docs/mcp-gitlab.md`'s threat-model paragraph; which scripts, and their credential boundary, a
project's own `project_params.md`, "Release & versioning"). A role never hand-assembles a
`glab`/`curl`/GraphQL call itself, and an operation neither the MCP nor a declared script covers is an
escalation (each role's own identity fail-stop step), never grounds to assemble one anyway. **Before
treating a tool's absence from the prompt as that escalation, measure the
channel first — a name simply not yet in the prompt is not the same fact as a dead server process; see
§11's `ToolSearch`-then-`health` rule.** It is a mandatory read before any tracker mutation, any git
operation, or the first potentially long-running or filesystem-wide shell command of a session
(manifesto.md §9, the field-notes read gate) — read it once per session, not once per call.

Project facts (hosts, project ids, label ids, module names) never belong here — they live in each
consumer's own docs.

**§4 and §5 below are deliberately gone, not renumbered — a numbering GAP, not an oversight.** Every
`glab`/shell mechanic they used to document (GraphQL argument encoding, the MR-thread byte-safe shell
recipe, merge/closing shell mechanics) is now either performed by an MCP tool directly, or was a defect
of `glab`'s own argument handling that simply stopped mattering once the shell stopped being the
primary channel. Renumbering the sections that remain to close the gap would break every reference to
this file by number, in its own siblings and beyond — the gap costs less than that would. **The retired
shell recipes are not deleted outright: they move to `docs/gitlab-field-lessons.md`**, a single
unmaintained, non-extended file no agent loads, kept only as a human/CI escape hatch. §1-§3 below keep
only what a tool can never close — a consequence, not a call — or general Windows/shell/encoding lore
that was never GitLab-specific in the first place. §6 keeps only the behavioural rules that outlive
`glab` itself. **§7-§10 are untouched: git is not GitLab, and none of it ever moved into the server.**

## 1. GitLab work items (Issues/Tasks)

Creating, updating, closing and relating a work item, and mutating its labels, all go through the MCP
tools (`work_item_create`, `work_item_update`, `work_item_children`, `item_close`,
`label_add`/`label_remove`, `labels_ensure`, `status_transition`) — a role never assembles the GraphQL
or REST calls this section used to document by hand (the retired mechanics are in
`docs/gitlab-field-lessons.md`). What remains here is the one consequence no tool can ever close,
because it is not a call at all — it is what GitLab itself does to history that already exists:

* **Deleting a project label anonymizes its entire history — renaming it rewrites that history live.**
  A label's `resource_label_events` rows survive the label's own deletion, but each row's `label` object
  becomes `null`: the name is gone from every past add/remove event, so anything that mines history by
  matching on label name silently stops finding those events. The reference is live, not a snapshot, so
  renaming a label likewise changes what its historical events display, retroactively. Verified
  empirically on this GitLab CE instance.

## 2. Non-ASCII / multiline content

Content passed to an MCP tool's own input schema is guaranteed byte-safe — the server manages every
shell/argv encoding boundary this section used to document by hand (the retired mechanics are in
`docs/gitlab-field-lessons.md`). What remains here is repair lore for content that is already
corrupted, which is not itself an operation any tool performs:

* **A body can be partially mojibake.** Never blanket-repair a whole string with a single encoding
  round-trip if only part of it went through a broken path — a genuine em-dash or other UTF-8-only
  character will corrupt on a full-string cp1251 round-trip. Repair line-by-line with a try/except
  fallback that leaves already-clean lines untouched.

## 3. Windows/PowerShell CLI quoting & encoding traps

**Not GitLab-specific, and does not shrink with the MCP switch.** This is general Windows/PowerShell/
shell mechanics that applies to any tool-call argument or file an agent writes, GitLab-related or not.

* **PowerShell's `Out-File -Encoding utf8` writes a BOM that breaks JSON parsing** — write UTF-8 text
  with an explicit no-BOM encoding API instead.
* **`curl | python -c "json.load(sys.stdin)"` on Windows decodes/encodes using the locale codepage
  (commonly cp1251), silently mangling non-ASCII text**, and can give false negatives on
  containment/mojibake checks (a clean value reads back as "corrupt", or vice versa). Do any
  read-modify-write of non-ASCII content inside one `PYTHONUTF8=1 python` script using `urllib`
  with explicit UTF-8 encode/decode and UTF-8 file opens — no shell pipe between curl and python. After
  writing, fetch back and assert the content survived.
* **A `python -c "..."` inside double quotes in a POSIX shell lets the shell eat backtick
  command-substitution syntax** — a body containing Markdown code spans can silently lose chunks while
  the command still reports success. Write the script to a file and run it, don't inline it.

## 6. `glab`/token/identity discipline

The MCP server resolves its own host and holds its own credential for its process lifetime; a project's
own small, explicitly declared script channel resolves its own credential the same way, independently,
when a role runs one of those scripts (a project's own `project_params.md`, "Release & versioning",
records which scripts and under what boundary). Neither path has a role itself typing a `GITLAB_TOKEN`
export or a `glab` invocation, and the shell-level traps this section used to document (host resolution
from cwd, the token not persisting between shell calls) do not exist in either path (the retired
mechanics are in `docs/gitlab-field-lessons.md`). What remains here is behavioural, not a CLI mechanic —
it binds a human at a terminal, an escape-hatch shell script, and the orchestrating session's own
occasional `glab` use alike:

* **`glab auth login` / `glab config set token` are destructive to every other concurrent session.**
  The glab config file is user-global, shared machine state — it is NOT scoped to a repo checkout or a
  worktree. Writing it from one session silently swaps the identity every other concurrent session's
  glab calls run under, including an orchestrating session that assumes it is still itself. Authenticate
  exclusively via an inline `GITLAB_TOKEN` env var; never mutate the shared config from an
  automated/dispatched session.
* **A permission floor is an escalation, not grounds to borrow a stronger identity.** Hitting a
  platform-level wall an execution identity's project role does not clear (CI/CD variables is the
  measured case) means the role escalates exactly as it would for any other ambiguity — it never reaches
  for another role's token or a shared/ambient credential instead.
* **A confirmed-dead server has no shell fallback either.** A tool genuinely absent right now (§11)
  is the one case where reaching for the shell instead looks most justified — escalate (§11's
  measure-first rule, then the ordinary escalation path) instead.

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
* **The no-token-on-argv ban is GENERAL, not `git`-specific — it is about the process list and the log,
  not about which binary is being invoked.** A token readable via a process listing (`ps`) or landing in
  a log line is exactly as exposed whether the command word is `git push`, `curl`, or anything else; there
  is nothing about the reasoning above that is particular to git. Every vendored `curl` script in this
  repository's own `tooling/` directory that authenticates against GitLab keeps the token off argv the
  same way: a small `curl` config fed through `-K`, never `--header "PRIVATE-TOKEN: ..."` on the command
  line. Two shapes of that config are both legitimate, chosen by whether the call's own request body
  already claims stdin:
  * **`-K -`, the config piped on stdin** (`printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" | curl -K -
    "$@"`, usually behind a small `curl_auth()` helper) — the default, used whenever the call has no body
    on stdin of its own (a GET) or sends its body from a separate file (`--data-binary @path`, never
    `@-`, in the same call).
  * **`-K "$file"`, the config in a real temp file** — used ONLY when the call's own request body is
    itself already being fed to curl via stdin (`--data-binary @-`), so stdin cannot also carry the
    auth config. The file lives in a directory the script already cleans up (a `mktemp -d` under an
    existing `trap ... EXIT`), never left behind. Verified empirically that a real GitLab
    instance accepts a request built this way — header from a temp file, non-ASCII body from a separate
    file — with the body surviving byte-for-byte; this is not merely assumed to work by analogy with the
    stdin form.
  Both shapes are checked into version control as the single source: a future script reads them off an
  existing vendored `curl_auth()` (or the `-K "$file"` variant where stdin is already spoken for) rather
  than re-deriving the choice.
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
* **In POSIX sh, a prefix assignment (`VAR=$(cat file) command ...`) does not expand variables in the
  same command's own arguments.** This is a shell rule, not a git or GitLab behaviour: the argument
  list is word-expanded *before* the prefix assignment takes effect, so a `${VAR}` in those arguments
  gets whatever `VAR` held in the parent shell — usually nothing — not the value just assigned. Broken
  form: `VALUE=$(cat testfile.txt) echo "The value is: ${VALUE}"` prints `The value is:` (empty).
  Working form: `VALUE=$(cat testfile.txt) && echo "The value is: ${VALUE}"` prints `The value is:
  test_value_123`. When the unexpanded value is a credential — as in a push — the request goes out with
  an empty password and the server answers `HTTP Basic: Access denied`, which reads exactly like a bad
  or expired token and costs the same fruitless diagnosis as the entry above.
  **Telling the two apart at the point of failure:** re-run the same command with the credential helper
  already disabled for that one invocation (`-c credential.helper=`, the remedy the entry above
  prescribes). If it now succeeds, the helper was intercepting. If it fails identically, the credential
  never reached the command at all and the prefix assignment is the cause — an empty password fails the
  same way whether or not a helper is in the picture. See the push recipe above rather than embedding a
  token anywhere.
* **More than one repo-writing session sharing a single (non-worktree) working copy will collide** —
  the checked-out branch and uncommitted edits of one session can be clobbered by another. This is why
  isolation now defaults to every dispatch, not only a concurrent one (`workflow.md` §11): a solo
  dispatch isolated in its own worktree can never hit this collision, and the Architect no longer has to
  correctly judge "is this one concurrent?" on every dispatch to avoid it. A project that opts back into
  concurrent-only isolation (same section) reintroduces exactly this risk for anything dispatched
  outside that mode's own coverage, and must still isolate every genuinely concurrent dispatch, or
  serialize instead. This applies to any orchestrating session's own git operations too — don't switch
  branches or stash in a shared working copy while a dispatched session is actively using it.
* **A linked worktree is a fresh checkout: the repository's git-ignored files are NOT in it — a
  `.worktreeinclude` (next bullet) is the verified fix; a manual copy is only the fallback for a
  project that has not adopted one.** `git worktree add` materializes tracked content only, so
  everything deliberately kept out of version control — credential/token files, the local agent
  configuration, caches — is simply absent from the new directory. A project that ships its own
  `.worktreeinclude` at its repository root gets those files copied in automatically, at
  worktree-creation time, with no dispatch-time step at all; a project without one still needs
  whoever creates the worktree to copy the git-ignored files the dispatched roles read into it
  **before** dispatching anything — which files those are is a project fact, recorded in
  `project_params.md`. **The PAT file(s) under `secrets/gitlab/` are the one deliberate exception
  either way** — see two bullets down: a role resolves its own credential itself, from `git`, and
  needs nothing copied in for that specifically, and `.claude/secrets/` must never be listed in a
  `.worktreeinclude` for the identical reason.
* **`.worktreeinclude`: a plain path list at the repository ROOT, copied into every worktree the
  harness creates — verified empirically by actually creating a worktree and inspecting it, not
  merely read from the harness's own documentation, which is thin in places (its neighbouring
  `symlinkDirectories` setting, a directory-symlinking mechanism this is not, is documented by a
  single line with no format at all).** Syntax matches `.gitignore`: a `#`-prefixed line is a comment, a blank line is
  skipped, a bare glob (`*.log`) matches by name anywhere it appears, a path ending in `/` copies
  that directory and everything under it, and a plain relative path (nesting included, e.g.
  `sub/dir/file.md`) copies that one file, creating any missing intermediate directories at the
  destination. The list is read live from the CURRENT contents of the main working tree at
  worktree-creation time — an uncommitted edit to `.worktreeinclude` takes effect immediately, and
  the files it names need not be tracked at all (the common case, since the point is copying
  git-ignored content that by definition has no committed version to check out). This means the
  copy of `.worktreeinclude` that lands INSIDE the new worktree is an ordinary tracked file like any
  other and reflects whatever commit the worktree is based on — it can legitimately differ from the
  uncommitted version just read from the main tree to decide what to copy; the two are not the same
  read and do not need to match. A symlink entry, and an entry whose destination would escape the
  worktree through a committed symlink, are silently skipped rather than followed or copied. Never
  list `.claude/secrets/` here (above) — a role resolves its own PAT from the main checkout through
  `git`, never through a worktree-local copy.
* **A role dispatched into a linked worktree needs no PAT file copied into it — resolve the secrets
  directory itself, from `git`, instead of assuming a worktree-local copy.** `git rev-parse
  --path-format=absolute --git-common-dir` names the SAME `.git` directory from the main checkout and
  from every worktree linked to it alike (verified empirically: it equals `--git-dir` in the main
  checkout, and still resolves to the main checkout's own `.git` — never the worktree's private
  `.git/worktrees/<name>` administrative area — from a linked one) — its parent is therefore always the
  main checkout's own root, one `dirname` away, regardless of which one the current process's own
  working directory happens to be. **Run this command PLAIN — its own, standalone command, with no
  assignment and no `$(...)`/backtick substitution wrapped around it — and read its printed output
  directly, rather than capturing it.** A harness-level worktree-isolation sandbox, a layer distinct from
  anything under this project's own `tooling/hooks/`, refuses ANY command that nests a `git` invocation
  inside a substitution from a dispatched worktree — EVEN a bare, standalone
  `SECRETS_DIR="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/secrets/gitlab"`
  assignment with no push anywhere in the same command, denied with "this command names git in a form too
  complex to verify that it stays inside the worktree" — verified empirically, from inside an actual
  dispatched worktree (`docs/decisions/worktree-push-recipe.md`'s "Sandbox behaviour" section records the
  exact forms tried). Take the plain
  output's own parent directory (drop the trailing `/.git`) and append `/.claude/secrets/gitlab` — that is
  the secrets directory, the SAME whether you're in the main checkout or a linked worktree — and carry it
  from here on as a **plain literal string, never a shell variable substituted from another command**:
  spell out the full path (e.g. `<checkout-root>/.claude/secrets/gitlab/<role>.pat`, falling back to
  `<checkout-root>/.claude/secrets/gitlab/agent.pat` per the two identity shapes) directly, in whichever
  single command uses it — but ONLY inside a command already headed by `git` or `glab` (see the next
  bullet for why that restriction is load-bearing, not stylistic). A GitLab MCP server built on this
  project's own `tooling/mcp-gitlab/` conventions resolves the identical fallback automatically on the
  READ side (its own `createClient()`), so nothing needs to be composed by hand there at all — this
  bullet is about the shell/`git` side specifically, the one a role's own agent-def still composes by
  hand for `git push` and (where no MCP server is adopted at all) for `glab`.
* **A secrets-directory path is safe in this project's own documented uses ONLY because each keeps it
  inside a command a project's own fence (`gitlab-fence.cjs`, where adopted) already trusts wholesale — a
  `git`/`glab`-headed command's carve-out, never a property of writing the path as a literal instead of a
  variable.** That fence's secrets-path filter denies ANY segment that references `.claude/secrets` — a
  literal path and a variable-expanded one alike — with exactly ONE exemption: a segment whose own
  resolved command word is `git` or `glab` is exempted WHOLESALE, every argument token included,
  regardless of what any of them name. Outside that carve-out, a LITERAL path reference (`cat
  .claude/secrets/gitlab/coder.pat`) is denied outright — and, a DISTINCT, narrower gap, since the filter
  is a textual match with **no shell-variable expansion**, a reference that only exists after expanding a
  shell variable (e.g. `$SECRETS_DIR`) is additionally invisible to it, even where the literal form would
  have been caught. Verified empirically, directly against `tooling/hooks/gitlab-fence.cjs`: once a
  `SECRETS_DIR` variable has been assigned (a bare `NAME=value` assignment is itself allowed — there is no
  command to check yet), a **bare, standalone** `cat "$SECRETS_DIR/coder.pat"` — no `git`, no `glab` in
  the same segment — is **allowed** and prints the token straight into the session transcript; the same
  command written with the literal path instead is denied there, precisely BECAUSE neither one is inside
  a `git`/`glab`-headed segment — the carve-out, not the literal/variable distinction, is what would have
  saved it. This project's documented recipe (previous bullet) never does either: it embeds the secrets
  path — a plain literal, never a variable — as one argument of a `-c credential.helper=...` value
  inside a command whose resolved command word is `git`, the fence's one carve-out. **The restriction that keeps this safe is discipline, not fence coverage: never reference a
  secrets-directory path — literal or variable — as, or inside, a command whose own resolved command word
  is anything other than `git`/`glab`, and never in a THIRD, otherwise-unrelated command sharing the same
  Bash tool call as either of those two.** A future reference to a secrets path that is not itself headed
  by `git` or `glab` would be denied outright in literal form, and would reproduce the exact invisible
  bypass just described in variable form; there is no way to add either safely without that restriction,
  and no fence-side fix closes the variable-expansion gap (matching variable expansion in a heuristic
  guard is undecidable in general, not merely unimplemented here).
* **Two independent, unrelated systems both narrow the recipe down to exactly one shape — spell every
  path out as a plain literal, with no shell variable and no command substitution anywhere in the single
  command that runs the push.** Verified empirically, from inside an actual dispatched worktree — two
  Coders hit this independently on separate, unrelated work, and the push that carried this fix itself
  proves the shape (`docs/decisions/worktree-push-recipe.md` records the measurements and the decision
  in full). `tooling/hooks/push-credential-guard.cjs` reads the RAW text of a `git push` invocation and
  requires the literal string `credential.helper=!` to actually appear in one of its own `-c` argument
  tokens — hiding that whole `-c` value behind a shell variable (e.g. a `CRED_ARG="..."` assigned earlier
  and referenced as `-c "$CRED_ARG"`) makes that literal text invisible to the guard's own tokenizer, the
  identical shape of blind spot the previous bullet already names for `gitlab-fence.cjs`'s secrets-path
  filter — so that half of the recipe was never negotiable. The harness's own worktree-isolation sandbox
  (two bullets up) independently refuses ANY `git` invocation nested inside a `$(...)`/backtick
  substitution from a dispatched worktree, regardless of whether a push follows in the same command — so
  the secrets-directory half cannot be computed by substitution either, only read from a standalone
  command's own plain output and then typed out literally from there. **Neither constraint is a defect to
  route around, and loosening either one is not this project's call to make:** the sandbox belongs to the
  harness, not to this repository, and it is correctly protecting a real boundary — a worktree-isolated
  agent's git operations reaching outside its own worktree, which resolving the MAIN CHECKOUT's own
  secrets directory from inside a worktree deliberately does, by design, every time. And a guard whose
  tokenizer resolved a shell variable could never again distinguish a correctly-configured push from one
  merely claiming to be one — the exact property `push-credential-guard.cjs`'s own header already names as
  unrecoverable ("matching variable expansion in a heuristic guard is undecidable in general, not merely
  unimplemented here"). The recipe printed in every `agents/<role>.md`'s "Push credential" step follows
  exactly this shape.
* **A document that merely QUOTES this same recipe trips `push-credential-guard.cjs` too — a known,
  accepted false positive, not a bug to route around.** The hook collects every heredoc in a Bash
  command and recursively evaluates the heredoc BODY as a command string; a document authored through a
  Bash heredoc whose text quotes a `git push` recipe (this repo's own release notes, built around the
  recipe two bullets up, are the recurring example) is read as a real push and denied the same way a
  smuggled one would be. The recursion is the point of the check, not a defect: without it a genuine
  push could be hidden inside a heredoc and never inspected, and telling document text that quotes a
  command apart from a command about to run is not decidable in general — the identical class of limit
  already named above for `gitlab-fence.cjs`'s inability to see through shell-variable expansion. **The
  rule is therefore about how a document gets authored, not about the hook: a document is written with
  the `Edit`/`Write` tool, never through a Bash heredoc**, which the hook never inspects at all (it only
  ever looks at a Bash command's own text). A role whose tool allowlist has no `Write` still has a
  route: create the file empty with a Bash command that carries no push text (`: > path/to/file.md`),
  then fill it with `Edit`.
* **Under `isolation: "worktree"`, a dispatched role's worktree may be checked out on a placeholder
  branch of the harness's own naming (e.g. `worktree-agent-<id>`), never on the Task branch itself.**
  This is not a defect of the dispatch mechanism — it is the only outcome available to it against a
  general git constraint that has nothing to do with GitLab, this project, or any particular harness:
  `git worktree add <path> <branch>` refuses outright, unconditionally, whenever `<branch>` is already
  checked out in ANY other worktree of the same repository, whoever created it. Verified empirically:
  `git worktree add <scratch-path> <branch-checked-out-elsewhere>` fails with `fatal: '<branch>' is
  already used by worktree at '<path>'` (exit 128) and registers nothing — the attempt is a clean
  no-op, not a partial worktree left behind to clean up (`git worktree list` shows no trace of it
  afterward). The collision this project actually hits is a rework round dispatched while an earlier
  round's own worktree for the SAME Task is still sitting there holding the Task branch — but the
  constraint itself is general: it fires identically for any two worktrees contending for one branch
  name, on any project, under any harness that calls `git worktree add` this way; a harness could only
  avoid the symptom by never reusing the Task branch name for the worktree it hands out, which is
  exactly the placeholder-branch behaviour being described.
* **Reaching into the other worktree to fix this is never the answer — two independent grounds, either
  one alone forecloses it.** The workspace-boundary rule (never edit a checkout of this repository
  anywhere else on the machine, never switch branches there) rules it out by instruction;
  `worktree-isolation-guard.cjs` rules it out mechanically for the branch-mutating commands it covers.
  And even absent both: attempting `git checkout <task-branch>` from the placeholder worktree hits the
  identical git-level refusal above, since the branch is still held by the other worktree — there is no
  git operation that legitimately moves a branch's checkout from one worktree to another without first
  removing the worktree that holds it, which is not this role's decision to make.
* **The recipe: create a differently-named local branch from the fetched remote tip, work there, push
  to the Task branch by name.** From the placeholder worktree: `git fetch origin <task-branch>`, then
  `git checkout -b <local-name> origin/<task-branch>` — a `-b` off a remote-tracking ref is a plain
  new-branch creation, never a second checkout of `<task-branch>` itself, so the constraint above never
  fires against it (the branch it creates carries a name nothing else holds). Verify no divergence
  before doing any work: `git rev-parse HEAD` must equal `git rev-parse origin/<task-branch>` — nothing
  else is expected to have pushed there since the fetch; a mismatch means someone else pushed in the
  meantime and is a STOP, not something to silently rebase past. `checkout -b <local-name>
  origin/<task-branch>` does set `<local-name>` to track `origin/<task-branch>` automatically — but
  that tracking relationship is exactly why a **plain** `git push` from there fails, not why it would
  succeed: under `push.default=simple` (Git's default since 2.0, and this project's actual effective
  value — no override anywhere in it), a plain `git push` refuses client-side, before contacting the
  remote at all, whenever the local branch name and its upstream branch name differ. Verified
  empirically from exactly this starting state: `fatal: The upstream branch of your current branch does
  not match the name of your current branch. ... git push origin HEAD:<task-branch>` (exit 128) —
  nothing is sent. Commit as usual, then push by **explicit refspec**, never a bare `git push`:
  `git push origin HEAD:<task-branch>` (the credential recipe above still applies — prepend its
  `-c credential.helper=...` pair to the same command) — it lands on the Task's actual branch and its
  already-open MR under the Task branch's own name, regardless of what the local branch is called in
  this one worktree.
* **Cleanup: a finished sub-session's worktree is the Architect's own step, at the same point it
  already checks in on a dispatch batch, never a new `tooling/` script.** The candidate alternative — a
  standalone sweep script — has no reliable signal of its own for "this worktree's sub-session is
  actually done": only the orchestrating session knows a dispatch has handed off (`handoff::done`
  observed, its work already pushed) and is not about to be reused for the next rework round in place;
  a background sweep would have to reinvent that same check or risk removing a worktree still in use.
  The Architect already performs a per-round check after every dispatch batch (§11's round loop); adding
  `git worktree remove <path>` there, once a round's handoff is confirmed and nothing further is
  expected from that specific worktree, costs nothing new and uses only what `git worktree` already
  provides — no script, no new gate. **That same step covers the placeholder's own branch, not only the
  directory:** `git worktree remove <path>` first, then `git branch -d worktree-agent-<id>` (`workflow.md`
  §4) — the directory and the branch underneath it are two separate objects and removing one never
  removes the other. `git worktree remove` itself still refuses uncommitted changes unless forced, and
  forcing it blind is never the answer — that would discard work with no recovery path.
* **`locked` in `git worktree list --porcelain` does NOT reliably track a sub-session's liveness —
  measured directly against a live dispatched worktree, not assumed from the harness's own
  documentation, which says nothing about the annotation's lifecycle at all. It fails in BOTH
  directions, not one — neither a `locked` reading nor its absence is a safe signal.**
  * **False negative:** two currently-dispatched worktrees, both genuinely live at the moment of the
    read, DID carry `locked claude agent agent-<id> (pid <n>)` — but the recorded `pid` was IDENTICAL
    across both, because a dispatched sub-session runs inside the same OS process as its own top-level
    launch (this section's own earlier bullets), never a distinct child process of its own; the pid in
    the reason string therefore cannot distinguish one sub-session's liveness from another's, even
    where both happen to be locked. A THIRD worktree, holding a Task still genuinely open at
    `status::impl` with no `handoff::done` yet — i.e. an actively in-progress dispatch, not a finished
    one — carried **no `locked` annotation at all** at the same read: an actively-worked worktree can be
    observed unlocked.
  * **False positive, measured separately at a different, already-closed Task's own worktree
    cleanup:** a worktree whose Coder sub-session had already returned and whose Task had already
    closed — verified clean (`git status --porcelain` empty) and landed (HEAD `256bbf4` an ancestor of
    `master`), a genuinely finished worktree by every other measure — still carried `locked claude
    agent agent-a0e284a0941cd1dc8 (pid 27032)`, and `git worktree remove` refused outright: `fatal:
    cannot remove a locked working tree, lock reason: claude agent agent-a0e284a0941cd1dc8 (pid
    27032)`. That single reading, taken at Task-close time, is all the measurement supports: the lock
    persisted long enough to refuse that one removal attempt — no
    claim here about how long a confirmed-finished worktree stays `locked` in general (the harness has
    separately been observed clearing worktrees on its own, below).
  Together these falsify "locked tracks liveness" in either reading: its absence does not mean finished
  (false negative, above), and its presence does not mean still running (false positive, above).
  **Consequence: `locked` must never be read as, or substituted for, "this worktree's sub-session is
  confirmed finished"** — `core/task-close.md`'s Worktree Cleanup criterion deliberately does not use
  it as an identification signal, keeping that fact one only the closing session's own tracker
  knowledge can supply (`handoff::done` observed, work pushed) rather than a `git worktree list` field;
  the same section also covers what to do with a `locked` worktree that meets every removal property
  and still refuses `git worktree remove` — leave it in place, same as any other unremovable worktree,
  since the harness has been observed clearing such worktrees itself. A future change reaching for
  `locked` as a mechanical liveness proxy needs a stronger measurement than this one, not a re-reading
  of the same data.
* **"Uncommitted changes" is not always real work — a worktree can come back `MM` (modified in both
  index and worktree) under `git status --porcelain` with zero actual changed lines, whatever produced
  that state.** Measured directly: two orphaned worktrees each showed several files in `MM` state under
  `git status --porcelain`, while `git diff HEAD` in both was empty, 0 bytes — not one line of real work
  in either; the exact mechanism that flagged them was not established, and the recipe below does not
  depend on it. The named, permitted exit before any `--force`: run `git diff HEAD > <file>` from
  inside the worktree, with `<file>` a path OUTSIDE the worktree (e.g. the main checkout, or any other
  absolute path elsewhere) — never inside the tree `--force` is about to remove, or the saved patch is
  destroyed along with it — and check the saved file's size. **Empty** — there is nothing to lose, the
  removal is reversible in principle because the patch was captured, and `--force` is safe.
  **Non-empty** — the patch is already saved on disk, but deciding to discard the worktree is
  never this role's own call: STOP and ask the user, never force past it silently. This check covers
  tracked modifications only; `git diff HEAD` says nothing about **untracked** files, a separate
  condition it never shows — `git status --porcelain` lines starting `??`. Check for those too (e.g.
  `git status --porcelain | grep '^??'`) before concluding the worktree is empty, and treat any hit the
  same way as a non-empty diff: STOP and ask, rather than assume an empty tracked-diff means an empty
  worktree. An orphaned worktree from an interrupted or abandoned sub-session is the one case worth a
  manual `git worktree list` sweep when noticed, not a reason to automate the common case away.
* **No manual `git worktree add` fallback is offered for a harness that does not support
  `isolation: "worktree"` — measured, not a preference.** An unnamed manual path left every session
  that reached it free to invent its own directory: four different naming schemes turned up under one
  `C:\dev` tree (`agent-core-worktrees`, `agent-core-wt`, `dnd-helper-back-wt`,
  `dnd-helper-back.worktrees`) against the single uniform, harness-managed `.claude/worktrees/<name>/`
  default. A hand-created worktree also falls outside the harness's own automatic sweep, which clears
  only the worktrees it created itself — so the manual path silently disabled cleanup on top of
  scattering directories. A harness genuinely lacking the parameter is therefore an escalation to the
  user (`manifesto.md` §3, `architect/SKILL.md` §6), never an improvised worktree path of your own.
* **A `SessionStart` hook does not fire again for a role dispatched into a linked worktree — measured
  directly, not inferred from the MCP-approval behaviour above (§11) — that finding and this one share
  the same underlying cause (the dispatched sub-session runs inside the same session/process as the
  top-level launch, inheriting its state), they simply answer differently: MCP tools are already
  available there, a fresh `SessionStart` is not.** Read from inside a genuinely dispatched sub-session's
  own environment: `CLAUDE_PROJECT_DIR` is **empty** in that Bash tool's process environment, alongside
  `CLAUDE_CODE_CHILD_SESSION=1` and a `CLAUDE_CODE_SESSION_ID` — **neither of which distinguishes a
  dispatched sub-session from its own top-level interactive launch; see this section's own later bullets**
  for what that was wrongly believed to settle and what a further measurement corrected — and the
  session's own JSONL transcript (`~/.claude/projects/<project>/<sessionId>.jsonl`) carries
  exactly ONE `hookName: "SessionStart:*"` attachment for the entire session's lifetime — at the
  session's true top-level launch, with `cwd` the main checkout, never a second one at the point a
  Coder/Reviewer/etc. role is dispatched into a worktree. **Consequence: no `git config --worktree ...`
  (or any other per-worktree state) can be established by a `SessionStart` hook keyed to the dispatch
  itself** — there is no dispatch-time `SessionStart` event to hook at all in this harness's actual
  dispatch mechanism (a dispatched role continues inside the SAME session/process that already ran its
  one `SessionStart`, in the main checkout, rather than spawning a fresh session of its own inside the
  worktree). A guard that needs to run once per worktree, before a dispatched role's first git operation
  in it, needs a different trigger than `SessionStart` — one that actually fires at worktree-creation
  time (the harness's own worktree setup — the `.worktreeinclude` bullet documented earlier in this
  same section cannot help here either, since it only copies files into the working tree, never into
  the git admin directory a `--worktree`-scoped config lives in) or per-invocation (a `PreToolUse` guard
  on the operation itself), never a session-lifecycle hook a dispatched sub-session never re-enters.
* **A dispatched sub-session's own `PreToolUse`/`PostToolUse`/etc. hooks execute from `$CLAUDE_PROJECT_DIR`,
  which resolves to the MAIN checkout, never the sub-session's own worktree — verified directly, a
  consequence of the same fact the bullet above already established (the dispatched sub-session runs
  inside the SAME session/process as the top-level launch, which started in the main checkout, and never
  spawns a fresh process of its own rooted at the worktree).** Every hook entry this project wires in
  `.claude/settings.json` (or that a consumer's own copy carries after `bootstrap.sh`) names its script
  as `node "$CLAUDE_PROJECT_DIR/.../tooling/hooks/<hook>.cjs"` — that variable is resolved ONCE, from the
  top-level session's own project root, and stays pinned there for the dispatch's entire lifetime,
  whatever worktree the dispatched role is actually given to work in. **Consequence: a hook FIX authored
  by editing a `tooling/hooks/*.cjs` file inside a worktree can never be verified end-to-end by the very
  session that wrote it** — that session's own Bash tool calls keep running against the UNCHANGED
  main-checkout copy of the hook for the rest of its dispatch, regardless of what its own worktree now
  contains; only a session actually running IN the main checkout (ordinarily the Architect, at the point
  it merges the fix) ever exercises the edited version. This is not a reason to avoid editing a hook from
  a worktree — it is why such a Task's own "done when" cannot include "and I confirmed the fixed hook
  actually fires", only a manually-constructed oracle run directly against the source file under `node`
  (exactly what this project's own `tests/*-guard.test.sh` family already does, deliberately never
  relying on the harness's own hook dispatch to prove a fix).
* **A `checkout`/`switch`/`stash`/`reset`-denying hook keyed on `CLAUDE_CODE_CHILD_SESSION` (see the
  preceding bullet's own "dispatched sub-session" predicate) DOES receive that variable in its own
  spawned process — measured, for one branch-mutating verb, in the main checkout, from a NON-isolated
  dispatch.** A role dispatched with no worktree isolation at all, working directly in the main
  checkout, ran `git checkout <a-nonexistent-ref>` there; the hook denied it, citing itself and the
  shared-checkout rule. **That measured only that the environment variable reaches the hook's own process
  for that one verb, in that one configuration — nothing more, and it was later recorded as such at the
  time.** It was NOT evidence that the variable distinguishes a dispatched sub-session from the
  Architect's own interactive session, and it was never read as such at the time either — but the guard
  built on it was, and that gap went unnoticed until it denied the Architect's own ordinary work in the
  main checkout: `CLAUDE_CODE_CHILD_SESSION=1` is set in the TOP-LEVEL interactive session's own Bash
  environment too, measured directly the same way. So is `CLAUDE_CODE_SESSION_ID`: read from inside a
  dispatched sub-session, it is IDENTICAL to the top-level session's own id, not a distinct one minted for
  the dispatch — a dispatched sub-session runs inside the SAME session/process as its own top-level launch
  (this section's own preceding bullets), so it is never issued an id of its own to gate on. No environment
  variable, and no field the hook's own `PreToolUse` payload carries either (`tool_name`, `tool_input`,
  `cwd`, `transcript_path` — `transcript_path` read from inside a dispatched sub-session resolves to the
  orchestrating session's own content, not the dispatched sub-session's own, the identical shape already
  recorded above for the transcript-banner mechanism this hook used before it switched to this
  environment variable), has ever been found to distinguish the two. A signal-free alternative was also weighed
  and rejected on its own merits, not for lack of a signal: denying a branch-mutating verb in the main
  checkout whenever any linked worktree exists at all (readable from plain `git worktree list`, no
  Claude-Code-specific signal) would deny the Architect's own recovery work at exactly the moment an
  active worktree-isolated dispatch makes that recovery necessary — see the hook's own header for the
  full account. The guard that was keyed on the environment variable is withdrawn.
* **That measurement could only be taken non-isolated, because an ISOLATED dispatch cannot take it at
  all — a separate, harness-native guard forecloses the attempt before the project's own hook is ever
  consulted.** From inside a worktree-isolated Bash tool call, both `cd <main-checkout> && git checkout
  <ref>` and `git -C <main-checkout> checkout <ref>` were denied — identically, even with the sandbox
  override on, which rules out ordinary OS-level sandboxing as the cause. The denial text ("this agent
  is isolated in the worktree ..., Refusing to run it — a worktree-isolated agent's git operations must
  target its own worktree") matches NOTHING in this project's own `tooling/hooks/*.cjs` (grepped the
  whole tree): it is not the project's own checkout/switch/stash/reset-denying hook's `denyMessage()`
  text, which is entirely different wording and cites its own originating Task by number. It is a
  separate, harness-native worktree-isolation guard that intercepts a `git` invocation redirected at the
  main checkout from a worktree-isolated dispatched session UNCONDITIONALLY, before and regardless of
  whatever verdict the project's own hook would have reached, and it fires even for a git subcommand
  invocation that would itself mutate nothing (a `checkout` of a nonexistent ref). Keeping these two
  guards distinct is what let a genuine third outcome be recognised here, instead of forcing the result
  into one of two anticipated readings: an isolated dispatch's denial says nothing about the project's
  own hook at all, and proving anything about that hook needs a vantage point the harness's own guard
  does not also foreclose — a non-isolated dispatch (above), the main checkout's own interactive
  session, or a manually-constructed oracle invoking the hook script directly, the same discipline this
  section's own preceding bullet already prescribes for an edited hook.
* **`CLAUDE_PROJECT_DIR` is EMPTY in a dispatched role's own Bash environment even when NOT
  worktree-isolated — this is not only the isolated-dispatch fact the preceding bullet already
  recorded.** Every hook entry is wired as `node "$CLAUDE_PROJECT_DIR/tooling/hooks/<hook>.cjs"`, yet
  the hook above still resolved and ran against a real path and produced its denial. The harness
  substitutes `$CLAUDE_PROJECT_DIR` itself at the point it invokes a hook's own command, from state the
  hook-invocation channel holds independently of whatever the dispatched role's own shell sees; a role
  must never expect to read that variable from its own Bash tool calls, isolated or not, and its absence
  there says nothing about whether a hook wired through it will resolve.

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

* **A wake-up needs either a blocking call that returns, or a process whose exit is the event — reading
  a status inside a turn never waits for anything on its own.** `pipeline_get` answers instantly from
  whatever state the pipeline is in right now — it spends a round trip, never a wait. Reporting "running"
  from a read like that and then simply ending the turn schedules nothing to speak next; the session goes
  silent until a human happens to look, which is the exact incident this whole discipline traces back to.
  Arranging an actual wake-up is a distinct, deliberate step, and it takes one of three shapes — reach for
  the one that matches what is actually being done, never invent a fourth:
  * **`mr_merge`, repeat-called, for the merge loop — nothing else belongs in that loop, and if you are
    about to merge, this is the tool, never a wait.** `mr_merge`
    waits on its own pipeline leg (and its own declared-barrier-job leg, where the project has one) with
    no opt-out: a head pipeline that is GENUINELY still running or delayed (`scheduled`/
    `waiting_for_resource`) is polled internally, inside the call, on a shared budget —
    not merely read once and refused on. A genuinely terminal, non-`success` pipeline actually
    refuses (rule `"pipeline"`); if the call's own budget elapses while the pipeline is still non-terminal,
    it answers with a distinct outcome instead (rule `"pipeline-running"`, or `"barrier-running"` for the
    barrier leg) meaning "still running, call `mr_merge` again" — never collapsed into the terminal
    refusal. A caller who wants a merge simply calls `mr_merge` again once the pipeline has had more time;
    there is no separate wait step to insert before or between calls, and no argument anywhere on this
    tool to skip or shorten the wait. **A head pipeline resting in `manual`/`blocked` is a THIRD, IMMEDIATE
    answer, never waited on at all** — that status means the pipeline has finished everything it will ever
    do on its own and is parked awaiting a deliberate act (playing a manual job, unblocking it); `mr_merge`
    refuses on sight with its own distinct rule (`"pipeline-awaiting-action"`, naming the blocking job(s)),
    never `"pipeline-running"`, since "call again" is the wrong answer for a pipeline that will never move
    on its own.
  * **`pipeline_wait`, for a wait where no merge is wanted at all** — a release branch watched for
    expensive-tier findings, a tag pipeline, someone else's pipeline. A single blocking call that returns
    once the pipeline reaches a terminal status or its own timeout elapses; it never merges, retries, or
    mutates anything, and it is never inserted between `mr_merge` calls — `mr_merge` already waits on its
    own legs internally. It answers the SAME `manual`/`blocked` case the same way: an immediate, distinct
    `"awaiting-action"` outcome (never folded into `"timeout"`), naming the blocking job(s).
  * **The background process (`tooling/pipeline-wait.sh`), whose EXIT is the wake-up event — the
    orchestrating session's own tool, never a dispatched execution role's, and never at the end of a
    turn** (`workflow.md` §11 owns the rule and its scope). For when the agent wants to keep working
    while it waits (dispatching, filing, reading — the ordinary case in `workflow.md` §11's round loop,
    where something else is almost always already in flight), and for any wait longer than
    `pipeline_wait`'s own per-call ceiling can reach — a session that stays alive after starting it, not
    one about to hand off. `manual`/`blocked` is its own exit code there too (5), distinct from success
    (0), failure (1) and timeout (2) — the identical third answer, in the one shape a background script
    can carry it.
* **Repeat-calling is the normal mode, not an error path — meet it here, not as a fallback.** A
  `pipeline_wait` call answering `"timeout"`, or an `mr_merge` call answering `"pipeline-running"`/
  `"barrier-running"`, both mean the same thing: the pipeline is still running, here is its current state,
  call again — never that the wait failed. Treat repeat-calling as the ordinary way a wait stays alive
  across more than one round trip, not as a sign something went wrong. **A `"manual"`/`"blocked"`
  answer (`"awaiting-action"` on the tool, exit 5 on the script, `"pipeline-awaiting-action"` on
  `mr_merge`) is never this — it is a call to action, not an invitation to call again**: play the named
  job(s), or declare them in this project's own `barrier.jobs` config, before trying again.
* **The per-call ceiling is a virtue, not a limitation.** Every outcome a bounded wait can produce — a
  terminal status reached early, or a graceful `"timeout"`/`"pipeline-running"`/`"barrier-running"` at the
  tool's own budget — leaves the calling agent awake and mid-turn; `pipeline_wait` additionally refuses a
  caller-supplied `timeoutSeconds` above the measured harness ceiling outright, rather than let a caller
  reach for a value that would come back as a bare client-side abort instead. There is no outcome in which
  the session goes silent with nothing scheduled to wake it. Treating a `"timeout"`/`"pipeline-running"`
  outcome as a failure and stopping there misses the point of the ceiling entirely.
* **`git push` is deliberately not covered by any of this — record the reason so the gap is not
  reopened.** A push is a shell command, not a tool, and wrapping `git` in an MCP tool solely to carry a
  wake-up reminder is not worth the surface it would add. The obligation moves instead onto the tools
  that are the next step anyway: nobody waits on a pipeline for its own sake, they wait in order to
  merge, hand off, or tag, and those are all tool calls. A `PostToolUse` hook on Bash that recognised a
  push and nudged the agent to arrange a wait was considered and is not being built — the option is
  visibly closed, not merely unconsidered.
* **The honest limit: nothing mechanical catches the remaining cases.** A hook sees the tool calls that
  happen, never the one that does not — there is no event for "an agent went quiet while a pipeline was
  running". The three forms above make arranging a wake-up cheap, and `pipeline_wait`'s own ceiling makes
  forgetting impossible inside a bounded wait, but an agent that skips arranging one in the first place is
  not something any hook here can catch. This is a known, stated limit, never a guarantee it does not
  have — an unenforceable rule written down honestly is worth more than one that silently implies a
  mechanical backstop it does not actually carry.
* **Lead any pipeline-related message with an explicit status marker** (e.g. "running" / "green" /
  "red: job X failed") and the live pipeline/MR URL, so the human can watch independently rather than
  waiting on a silent poll.
* **Re-read the tracker/pipeline state on every wake, not from session memory** — it is the source of
  truth, and a long wait may span compaction or an interleaved message.
* **A push/desktop notification signaling "done" or "parked" is the LAST action of a turn** — after
  every follow-up step (report text, cleanup) is already complete, never before. A notification that
  fires before the work it announces is actually finished defeats its own purpose.
* **A job sitting in `running` with a climbing duration and no new trace output tells you nothing on
  its own** — a slow job and a stalled job look identical from outside; duration by itself cannot tell
  them apart, so don't draw a conclusion from it in isolation.
* **The check is on the job's own process and its resource use, not on elapsed time or trace
  output** — a job blocked on a starved resource shows an idle process; a job actually doing work
  shows a busy one. That is the handle: look at what the job's own process is doing right now, not at
  the clock or at a log it has stopped writing to.
* **A truncated-download failure (an aborted connection, a corrupt or incomplete archive) is the same
  stall in its terminal form, not a defect in the change** — the job finally gave up waiting on a
  starved resource instead of hanging forever. Read it as the same condition as the idle case above,
  not as broken code.
* **Cross-check before calling it infrastructure, then act on the conclusion**: compare the same job's
  behavior on a known-good pipeline, and check whether the change even touches what that job exercises.
  If neither points at the change, say plainly that it is infrastructure — don't retry the job in a
  loop hoping the resource frees up, and cancel any superseded pipelines on older commits that may
  still be holding slots, via the MCP `pipeline_cancel`/`job_cancel` tools (Architect-only, same
  authority as `pipeline_retry`/`job_retry`).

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
* **Replacement:** scope the path explicitly (`/c/dev/...`); prefer `rg --files` or
  the harness's own Glob/Grep tools over `find` for file lookup; bound anything that can still run
  long with `timeout`.
* **Diagnostic (after the fact):** `Get-CimInstance Win32_Process -Filter "Name='find.exe'"`, compare
  each result's `ParentProcessId` against the live process list, and kill every one whose parent
  process no longer exists.

## 11. MCP server approval for a dispatched sub-session

* **Never assert the MCP channel is down without having measured it.** A `mcp__mcp-gitlab-<role>__*`
  tool missing from the current prompt is not by itself evidence of an outage: the identical absence
  shows up when Claude Code has simply deferred the tool (handed the session its name without loading
  its schema yet, one `ToolSearch` away from being callable, server perfectly healthy) and when the
  stdio server process is genuinely gone. The two states are indistinguishable from the prompt alone.
  Before reporting the channel down: `ToolSearch` for the tool you actually need, then call `health`
  (`ok: true`) for a direct, current answer instead of inferring one from what happens to be listed.
  Only a failed `health` call, or a call attempt that itself errors, is evidence of an outage — a name
  not (yet) in the prompt is not.
* **The symptom reads as "broken tokens", not as "server not approved".** A dispatched sub-session
  whose ONLY channel to GitLab is a project-scoped MCP server (`tooling/mcp-gitlab/`) can find every
  `mcp__mcp-gitlab-<role>__*` tool simply absent — not erroring, not listed at all — because Claude Code
  treats a `.mcp.json` server it has never been told to trust as `⏸ Pending approval` and never connects
  to it. Approving a project MCP server is normally an interactive human action (a one-time dialog); a
  dispatched sub-session has no UI to answer it, and the role can do NOTHING through that channel until
  it is pre-approved some other way — not "slower", not "degraded", genuinely nothing (`manifesto.md`
  §9's fence doctrine denies every other channel on purpose once one is adopted).
* **Two separate gates, easy to conflate — both were measured directly (`claude mcp list`, cheap, no
  API cost; cross-checked with a real `claude -p` tool call), never assumed from documentation:**
  1. **Workspace trust** (`hasTrustDialogAccepted` on the directory's own entry in the user's global
     `~/.claude.json` project cache) — a one-time, per-machine, per-project-directory decision normally
     granted the first time a human runs `claude` interactively in a new directory and accepts its trust
     prompt. **No committed file can seed this**, and non-interactive `-p` mode does NOT auto-grant it
     (the CLI's own help text: "the workspace trust dialog is skipped… only use this in directories you
     trust" — skipped means silently treated as untrusted, not silently accepted). Verified empirically:
     an otherwise-correct `enabledMcpjsonServers` list produced `⏸ Pending approval` until this was
     independently true.
  2. **Server pre-approval** — an `enabledMcpjsonServers` array (explicit, by name) or an
     `enableAllProjectMcpServers: true` flag (blanket). **Once workspace trust already holds, BOTH keys
     work identically, and BOTH the committed `.claude/settings.json` and the git-ignored
     `.claude/settings.local.json` work identically** — measured across all four combinations on the
     same directory. Before trust is granted, none of the four combinations does anything: the tool
     stays absent from every session, interactive or not.
* **A DISPATCHED sub-session (the Task tool) reads BOTH gates from the TOP-LEVEL session's own project
  directory, never from whatever working directory a dispatch prompt hands the sub-session.** Verified
  by omission: a linked worktree dispatched into carries no entry of its own at all in
  `~/.claude.json` and no `.claude/settings.local.json` of its own (worktree git-ignored files are never
  materialized — §7 above), yet a role dispatched into it reaches the MCP tools fine once the outer
  session's own project directory is trusted and has a server list — the sub-session shares the outer
  session's already-established MCP connections rather than re-negotiating its own. Do not chase this
  symptom by copying settings files into a worktree; there is nothing there to seed.
* **The fix, and where it lives:** `bootstrap.sh` writes the explicit `mcp-gitlab-<role>` name list into
  the CONSUMER's own COMMITTED `.claude/settings.json` (`enabledMcpjsonServers`), derived from the same
  `tooling/mcp-gitlab/policy.cjs` `ROLES` export step 6 already uses for `.mcp.json` itself, gated on the
  identical "committed `.mcp.json` names a determinable host" condition `gitlab-fence.cjs` arms on — see
  `project_params.md` §8 for the full decision record and `docs/mcp-gitlab.md` "Approval" for the
  operator-facing setup step. **What no file can do:** the workspace-trust half stays a one-time,
  interactive, per-machine step — run `claude` in the target directory at least once, before the first
  dispatched sub-session, and accept its trust prompt.

## 12. MCP tool module loading and restart requirement

`tooling/mcp-gitlab/server.cjs` loads every tool module once at process startup via `require()` and
caches them in a Map for the process's lifetime. Every "tools/call" request uses that same
loaded-at-startup registry; there is no hot-reload or file watch mechanism.

* **When a re-vendor lands a tool fix, the running server process still has the old, pre-vendor code
  cached in memory.** Both conditions must hold before the fix takes effect: the re-vendor has landed in
  `.claude/`, **and** the **TOP-LEVEL session** (which spawned the MCP server process) has been fully
  exited and restarted so the server reloads its modules. Dispatching a fresh sub-session inside the
  still-running top-level session does not restart the server — a dispatched sub-session shares the
  top-level session's already-established MCP connections (§11), so it inherits the same stale
  `require()`-cached modules. The failure mode is silent: a consumer syncs, sees the new code in
  `.claude/`, reasonably expects new behaviour, and gets the old one with no signal explaining why. It
  affects every tool in the family, not only the one that prompted this — a policy change, a new
  refusal, a fixed bug, all of it stays inert until restart.
* **The identical session-start caveat applies to a `PreToolUse`/`PostToolUse` hook and to
  `.claude/settings.json` itself, not only to the MCP server above.** A session's own Bash tool calls run
  through whichever hooks `.claude/settings.json` wired in AT THAT SESSION'S OWN START; a hook file
  edited, or `.claude/settings.json` re-pointed, mid-session takes effect only for a session that starts
  AFTER the change lands, never for the one that made it. Proving a just-edited hook's own verdict
  therefore means invoking the hook script directly as a subprocess, feeding it the same stdin JSON shape
  a real `PreToolUse` call would — never editing the hook/`settings.json` and re-testing through the live
  Bash tool in the same session, which would still be running the pre-edit hook (or none at all, if the
  hook was newly wired) and would silently pass a change that has not actually taken effect yet.

## 13. Ad-hoc verification & scratch output

**Not GitLab-specific, not a shell-quoting/encoding trap — a distinct topic of its own, not a fit for
any of §1-§12 above.** It is about WHERE a manual, uncommitted check leaves its files, on any project,
any OS, any tool.

* **An ad-hoc verification (a manual reproduction, a one-off diagnostic run — anything that is not a
  committed test or script) writes its scratch output OUTSIDE the repository working tree, never
  straight into the checkout.** Use a `mktemp -d` (or platform equivalent) or the session's own
  scratchpad directory. A project's `.gitignore`, and any redaction/retention a project has built for
  its OWN diagnostic tooling, cover known, declared paths — not wherever a manual run happens to point
  an output flag this time; a file dropped in the tree by hand sits outside both until someone notices
  and removes it by hand. **A run that can itself produce a process diagnostic/report dump (e.g. Node's
  `--report-on-fatalerror`) additionally passes every redaction flag the tool offers for it (e.g.
  `--report-exclude-env`)** — such a report otherwise captures the full process environment, secrets
  included, in plaintext, which is exactly what the flag exists to prevent.

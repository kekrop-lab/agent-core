### REQ-ANL-1 — The Analyst is a role of the `stack/requirements` layer and the only author of the requirements package
- **kind:** info
- **depends:** REQ-LAY-1, REQ-LAY-5, REQ-LAY-6, REQ-CHK-3

The Analyst is shipped by `stack/requirements`, not by the core: a project that does not select the layer has no Analyst. It elicits the owner's requirements and writes the functional and non-functional requirements of the package, and it keeps their statuses.
It writes no implementation fact, no code and no test. The Tech-Writer writes the implementation facts and the Architect keeps the technical clarification; neither edits a file of the package.

### REQ-ANL-2 — The layer manifest declares the Analyst as a role entry with a skill, an agent, a patterns template and a hook
- **kind:** req
- **depends:** VEN-ROLE-1, VEN-ROLE-3, VEN-ROLE-7, REQ-ANL-1

`stack/requirements/layer.json` has a `roles` entry named `analyst` with all of `skill`, `agent`, `patterns` and `hook`, each naming a file of the layer; the agent file carries the hook entry and nothing of the hook is wired in settings. A project that selects the layer gets the Analyst's skill, agent definition and `project_patterns.md` template installed where a core role's are; a project that does not select it gets none of them.
The template leaves the project specifics (the owner's name, the language of the requirements, the vocabulary of the product) as placeholders for the consumer's own `project_patterns.md`.

### REQ-ANL-3 — The Analyst's MCP tool set is the Tech-Writer's, behind one server of its own
- **kind:** req
- **depends:** MCP-ID-8, MCP-LROLE-1, MCP-LROLE-2, MCP-LROLE-16, REQ-ANL-2

The `tools` declaration of the entry is `{"like": "tech-writer"}`: the Analyst holds every write tool the policy grants the Tech-Writer and the read tools of every role, and no tool reserved to the Architect.
The `tools:` line of the Analyst's agent file names exactly one `mcp__mcp-gitlab-` prefix, `mcp__mcp-gitlab-analyst`.

### REQ-ANL-4 — The Analyst has its own GitLab identity, filled by the project and provisioned by the existing tooling
- **kind:** req
- **depends:** MCP-LROLE-5, MCP-LROLE-10, MCP-LROLE-12, MCP-LROLE-14, REQ-ANL-2

The identity table of the project's `project_params.md` carries a row whose folded label is `analyst`, and the project config `roles` carries the key `analyst` with `username`, `patFile` and `email`. `provision-identities` creates the user, the membership and the token of that row, and the server launched for `MCP_GITLAB_ROLE=analyst` reads `analyst.pat`.
A project that selects the layer and has no such row fails the provisioning check by naming the role.

### REQ-ANL-5 — The Analyst stamps the banner `[Claude Log | Analyst]` through the manifesto's Silent Mode rule
- **kind:** req
- **depends:** MCP-LROLE-17, REQ-ANL-2

The banner name of the role `analyst` is `Analyst`, so the role stamps exactly `[Claude Log | Analyst]` once on receiving a task, as the manifesto's Silent Mode rule requires of every role. Its skill carries no banner line of its own.

### REQ-ANL-6 — The role contract section of the Analyst's agent definition equals the body of its skill
- **kind:** req
- **depends:** VEN-ROLE-7, REQ-ANL-2

The agent definition of the role carries the role contract as a section, and that section is byte-equal to the body of the layer's `SKILL.md` of the role, so the dispatched sub-session and the skill state one contract.

### REQ-ANL-7 — The Analyst challenges the owner on four defects of a requirement
- **kind:** req
- **depends:** REQ-ANL-1, REQ-LAY-6

The skill requires the Analyst to raise with the owner: a contradiction between requirements; a gap, namely an error state, an empty state, a permission or a limit the requirement leaves open; wording that no test could decide; and a non-functional requirement that names no concrete standard and no measurable target.
The Analyst writes the requirement only after the owner has answered, and records the answer as the requirement's wording.

### REQ-ANL-8 — The Analyst writes a new or reworked requirement as `draft` and sets `approved` only on the owner's recorded approval
- **kind:** req
- **depends:** REQ-ANL-7, REQ-CHK-4

Every requirement the Analyst adds or reworks carries `draft`. It sets `approved` on a requirement only when the Issue the Task belongs to carries a record of the owner's approval that names that requirement, and its final message quotes that record.
Without such a record the Analyst leaves the requirement `draft` and says so in its final message.

### REQ-ANL-9 — The owner's approval record is a comment on the Issue that names the approved requirements and quotes the owner
- **kind:** req
- **depends:** REQ-ANL-8, REQ-ANL-18

A record names each approved requirement by its ID and quotes the owner's approving words. Approval of a requirement is therefore tied to the IDs it names, and a later edit of the requirement needs a new record (REQ-ANL-18).
Only the owner's word counts: a statement by an agent that the owner approved is not a record.

### REQ-ANL-10 — The write-boundary hook reads the package path from `requirements.path` and refuses every write on a configuration error
- **kind:** req
- **depends:** REQ-CHK-1, REQ-ANL-2

The hook allows writes inside the directory named by `requirements.path` of `.claude/docs-facts.json`. A missing or unreadable config, a missing `requirements.path` and a path that is absolute, equals the repo root or escapes the repo make the hook refuse every write, with a message naming the file and the key: a boundary that opens on a configuration error is no boundary.

### REQ-ANL-11 — The hook allows a write only inside the package and refuses the lock and every other path
- **kind:** req
- **depends:** REQ-ANL-10, REQ-ANL-23

For a call of a file-writing tool made by the Analyst, the hook allows the call when its target resolves inside the package directory. A path is resolved against the project root, with `..` segments and symlinks followed, and compared case-insensitively on Windows and case-sensitively on every other platform.
The project root is the one defined by REQ-ANL-23.
Any other target, `docs/facts.lock` and the implementation facts included, is denied before the tool runs; the message names the refused path and the package directory, and says that the lock is written by `accept` and implementation facts by the Tech-Writer.
A call by a tool outside the matcher, or with an unexpected payload, is not judged.

### REQ-ANL-12 — The hook is wired in the Analyst agent definition and binds the Analyst subagent alone
- **kind:** req
- **depends:** VEN-ROLE-8, VEN-ROLE-19, VEN-ROLE-20, VEN-ROLE-21, REQ-ANL-2, REQ-ANL-11

The hook is the single `hooks.PreToolUse` entry in the frontmatter of the layer's Analyst agent file, written in block style, with the matcher `Write|Edit|MultiEdit|NotebookEdit`; nothing of it is wired in `.claude/settings.json`. It runs only while the Analyst subagent is active and only in a workspace that has accepted the workspace trust dialog.

### REQ-ANL-13 — The hook judges the file-writing tools only; the lock is written by `accept` and a shell write is caught in review
- **kind:** info
- **depends:** REQ-ANL-11, REQ-ANL-16, REQ-CHK-10

A write made by a shell command, such as `docs-facts accept` (the only way the lock is written) or git, is not judged by the hook. The role's rule forbids a shell write outside the package and the lock, and the gate of REQ-ANL-16 and the Reviewer's check of the diff catch it.

### REQ-ANL-14 — The layer declares the kind `requirements` with the route Analyst then Reviewer
- **kind:** req
- **depends:** VEN-KIND-1, VEN-KIND-2, VEN-KIND-3, VEN-KIND-4, REQ-ANL-2

The `kinds` key of `stack/requirements/layer.json` has an entry named `requirements` with a `description`, `follows` set to `chore` and the `route` `["analyst", "reviewer"]`. A project that selects the layer can label a Task `kind::requirements`; one that does not select it cannot.
The route has no Tech-Writer stage: the Analyst writes the facts of the package itself. A requirement is written for the owner's need and an implementation fact never changes in this Task.

### REQ-ANL-15 — The Reviewer of a `requirements` merge request checks the approval record of every requirement newly set `approved`
- **kind:** req
- **depends:** REQ-ANL-7, REQ-ANL-9, REQ-ANL-14, REQ-CHK-4

For every requirement whose status is `approved` at the head of the merge request and was not `approved` at its base, the Reviewer reads the comments of the Issue the Task belongs to and checks that one names the requirement ID and quotes the owner (REQ-ANL-9). A requirement without such a record is a failed item, reported as an ordinary inline finding.
The Reviewer also checks that every path the diff touches lies in the package or is the lock, and that the Analyst's wording passes the four challenges of REQ-ANL-7.

### REQ-ANL-16 — A commit touching a file of the package by any identity other than the Analyst is refused under `requirements-package-author`
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-17, REQ-ANL-4, REQ-CHK-3

Both merge tools refuse an MR with a commit that touches a file under the package path and whose author email is not `roles.analyst.email`; the refusal names the rule, the commit and the file. The email is read from the project config at the tip of the target branch, never from the MR head, under the discipline of MCP-MR-17; a missing key refuses naming it.
The doc-first author check does not demand the Tech-Writer for such a commit: it judges the files of a commit outside the package as before, and a commit that touches both the package and another fact file is refused.

### REQ-ANL-17 — The package path of the gate is read from the config at the tip of the target branch
- **kind:** req
- **depends:** REQ-ANL-16, REQ-ANL-18, REQ-CHK-1

The gate reads `requirements.path` the way it reads the Tech-Writer's email: from the target branch tip, and from the MR head only when the target tip has no `.claude/docs-facts.json`. An MR cannot move the package by changing the key. Where the key is absent the layer is not selected and both legs of REQ-ANL-16 and REQ-ANL-18 are `not-applicable`, in `mr_merge_checks` and in `mr_merge` alike.

### REQ-ANL-18 — An approved requirement whose stamp changed and that is still `approved` at head is refused under `requirements-edit-returns-draft`
- **kind:** req
- **depends:** REQ-CHK-5, REQ-CHK-9, REQ-ANL-17, MCP-MR-32

For each requirement `approved` in its fact file at the base of the MR, whose stamp in the head lock differs from the stamp in the base lock and which is `approved` in its fact file at head, both merge tools refuse, naming the rule and the requirement ID. The stamp covers the body and the repo-file assets, so the edit is detected by it.
The status is read from the fact files at base and at head and never from the lock, which does not hold it. A requirement set `draft` at head, one removed at head, and one new at head are not refused by this leg.

### REQ-ANL-19 — For a `requirements` Task the chore legs on covered and existing facts skip the facts of the package
- **kind:** req
- **depends:** VEN-KIND-4, MCP-MR-16, MCP-MR-33, REQ-ANL-14, REQ-CHK-16

A requirements Task follows `chore` for the doc-first legs, and its purpose is to add, edit and remove requirements. The leg that every added or changed `req` fact has a test reference and the leg that no existing fact is edited or removed therefore leave the facts under the package out, whatever their `kind`; they judge every other fact as for a chore, so an implementation fact edited in the MR is still refused.
The chore verdict leg does not apply to a requirements Task: the merge gate does not ask it for `review::no-behaviour-change`.

### REQ-ANL-20 — The Analyst's core text and tools text each have a budget entry, and the budget check fails above it
- **kind:** req
- **depends:** SCR-2, REQ-ANL-2

`scripts/core-budgets.json` carries an `analyst` entry under `budgets` for the core text of the role and one under `toolPayloads` for its tools text. `check-core-budget` fails when either text is larger than its entry, and fails when an entry is missing.

### REQ-ANL-21 — The layer's index routes the roles to the Analyst's text and the Reviewer to the requirements checklist
- **kind:** req
- **depends:** VEN-ROLE-17, REQ-ANL-14, REQ-ANL-15

`stack/requirements/index.md` carries on-demand rows for the role `architect` that route it to the text on routing a `kind::requirements` Task and on the owner's approval record, a row for the role `analyst` that routes it to the writing section of the layer document, and one row for the role `reviewer`, triggered by the merge request of a `kind::requirements` Task, that routes it to the checklist of REQ-ANL-15.
No core file is edited for them, so a project without the layer reads none of them.

### REQ-ANL-22 — A requirement is set `approved` only in a Task whose parent Issue carries the approval record, and no record means no approval
- **kind:** req
- **depends:** REQ-ANL-8, REQ-ANL-9, REQ-ANL-14, REQ-ANL-15

The record of REQ-ANL-9 is read on the parent Issue of the Task. A `requirements` Task with no parent Issue, or whose parent Issue carries no record naming the requirement, has no approval: the Analyst leaves every requirement `draft` and asks the owner through its Task instead of guessing, and it never sets `approved` on a record it cannot quote.
The Reviewer reports every requirement set `approved` in such a Task as a failed item of REQ-ANL-15, an ordinary inline finding. A record that cannot be found counts as absent.

### REQ-ANL-23 — The write-boundary project root is the top of the role's own git working tree, found from the payload cwd
- **kind:** req
- **depends:** REQ-ANL-10

The project root is the top of the git working tree that contains the `cwd` of the hook payload: the nearest ancestor directory (the `cwd` itself included) that holds a `.git` entry, a directory or a file, so the role's own checkout, a linked worktree included, is its root. A payload without a usable `cwd` falls back to `CLAUDE_PROJECT_DIR`, else the process working directory; a `cwd` with no `.git` ancestor is itself the root. The root is never derived from the target, and `.claude/docs-facts.json` is read from that same root: a target in another checkout (the main checkout, for an Analyst dispatched into a worktree) is outside the boundary and denied.

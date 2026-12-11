<!-- VENDORED from agent-core@v2.53.1 — do not edit here; open a task in agent-core -->
# Agent Configuration (TEMPLATE)

**Ships ready to use — one key, already answered.** Copy to `.claude/agent_config.md` and change the
value only if you want the agents to address you in a language other than English. Do not edit this
vendored copy in place — it is under the drift guard.

`bootstrap.sh` does **not** seed this file (unlike `.claude/workflow_overrides.md` and
`.claude/project_params.md`): it is machine-local, not project-owned, and it must never be committed.
Two consequences, both yours to handle:

* **Add `/.claude/agent_config.md` to `.gitignore` before your first `git add .claude`.**
  `bootstrap.sh` never touches `.gitignore`, so nothing does this for you; `workflow.md#creating-work-items` requires the
  ignore alongside `temp_md/` and `.claude/secrets/`.
* Every machine and every fresh clone needs its own copy. When the file is absent nothing breaks —
  `manifesto.md#communication-language` falls back to English. That is the designed default, not a failure.

This file holds no coordinates: never a host, an id, a token or a path. Those live in
`.claude/project_params.md`.

---

## communication_language

Sets the language of all **user-facing natural-language communication** the agents produce
(`manifesto.md#communication-language`):

* chat messages, explanations and questions addressed to the user;
* the body of Reviewer and QA findings (the inline MR threads);
* the leading summary block of Issue/Task descriptions (`workflow.md#work-item-taxonomy` — do not restate that rule
  here).

It does **NOT** touch the project language contract: code, identifiers, doc comments, inline comments,
commit messages, branch names and file names stay **English** whatever this value is. It also does not
translate the `[Claude Log | <Role>]` banner or the fixed marker words (`Coder Note:`, `Warning:`, the
severity thread-tags) — tooling matches on those literally. Nor does it reach **dispatch prompts**
(`workflow.md#orchestrated-dispatch`): they are agent-to-agent plumbing, not a user-facing surface, and stay English
regardless of this value — except a verbatim quote of the user's own wording, which keeps its original
language.

**Value:** the language you want to be addressed in, as an ISO 639-1 code (`en`, `ru`, `de`, ...) or its
English name.

**Fallback:** if this file is missing, the key is absent or empty, or the value is one the agent cannot
resolve to a language, agents default to **English**.

**One caller reads this value programmatically, not just as prose an agent follows:** the Issue-intake
language-block gate resolves it through `tooling/mcp-gitlab/tools/lib/language-config.cjs`, which
recognizes "non-English" by a plausible-language-token *shape* rather than a closed list of real
languages — that module's own header documents exactly what shapes it accepts and the trade-off that
choice makes; read it there before assuming this value is checked against a real language list.

    communication_language: en

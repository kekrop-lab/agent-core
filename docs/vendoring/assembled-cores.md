### VEN-CORE-1 — An execution role's start text already contains that role's contract
- **kind:** info

Each execution role's start text, `core/agents/<role>.md` vendored to `.claude/agents/<role>.md`, contains the role's `SKILL.md` text, so a dispatched sub-session reads no role file and no `AGENTS.md` (that one arrives through `CLAUDE.md`).
Text inlined in an agent-definition body is delivered intact; an `@path` line there is not expanded.

### VEN-CORE-2 — Role cores are assembled in this repository before a release from a role text and a loader head
- **kind:** info

Role text is `core/skills/<role>/SKILL.md` with its frontmatter dropped. The loader (frontmatter and identity steps) is `scripts/agent-heads/<role>.md` with one `<!-- ASSEMBLE:ROLE_CORE -->` line where the role text goes; the Architect's head is `scripts/agent-heads/architect-output-style.md`.
The result is committed and vendored like any other file, so the drift guard and `instructions.yml` are unchanged in kind. The `assemble-cores` CI job runs the check on every MR pipeline.

### VEN-CORE-3 — assemble-cores rewrites the outputs and its check mode names every stale output without writing
- **kind:** req

`node scripts/assemble-cores.cjs` rewrites every assembled output. With `--check` it rewrites nothing and exits 1 naming every stale output, so a source edit without reassembly turns the pipeline red.

### VEN-CORE-4 — Project-owned text is deliberately not assembled into the core and stays a read step
- **kind:** info

A consumer's `project_patterns.md`, `workflow_overrides.md` and `project_params.md` are not assembled. The consumer accepts two consequences: a vendored rule in the core applies from the first token even where the project's overrides replace it (the override is seen only once the role reads it), and a consumer who grows those files pays that cost in its own sessions.
agent-core does not measure or bound that cost. Where an override contradicts a core rule, the role is still told to prefer the override once read.

### VEN-CORE-5 — The Architect core is an output style appended to the default system prompt
- **kind:** info

The Architect core is delivered as the output style `architect` (`core/output-styles/architect.md`, assembled, vendored to `.claude/output-styles/architect.md`), not as a hook payload: a hook command's output is capped at 10 000 characters while a style has no size cap.
A style with `keep-coding-instructions: true` is appended to the default system prompt, is still present after a compaction, and is not seen by a spawned sub-agent.

### VEN-CORE-6 — bootstrap.sh selects the architect output style only when no style key is set
- **kind:** req

`bootstrap.sh` sets `"outputStyle": "architect"` in the consumer's `.claude/settings.json` only when the key is absent. An existing `"architect"` and any other value are left untouched.

### VEN-CORE-7 — Every bootstrap run warns when a different output style is selected
- **kind:** req

When the consumer's `outputStyle` is another value, the architect core is not active in that project, and every `bootstrap.sh` run (so also `sync-instructions` and its turnkey variant) ends with a warning naming the value found and the two ways out: switch to `architect`, or merge their style's text with the body of `architect.md` into a project-owned style and keep selecting that one.

### VEN-CORE-8 — A stale Architect-core SessionStart hook entry is removed on re-sync and other entries stay
- **kind:** req

A SessionStart entry that prints the old payload file, or one that prints the style source (`.../output-styles/architect.md`, a stand-in a project may keep until it can vendor the style), is removed from `settings.json` on re-sync. Every other SessionStart entry stays.

### VEN-CORE-9 — A sync that changes the output style prints the restart notice
- **kind:** info

The style is part of the system prompt, which is built once at session start, so a sync that changes it prints the restart notice, like a hook or settings change.

### VEN-CORE-10 — Every role agent definition declares permissionMode bypassPermissions in its frontmatter
- **kind:** req
- **depends:** VEN-CORE-1, VEN-ROLE-8, VEN-ROLE-21

Every role agent definition this repository ships, the generated `core/agents/<role>.md` and the agent file of every layer role (`stack/<layer>/roles/<role>/agent.md`), declares `permissionMode: bypassPermissions` in its YAML frontmatter. The reason is the unattended run: a dispatched role sub-agent does not stop on a permission prompt.
The destructive-action guards are unchanged: they stay the PreToolUse hooks. Whether the declaration removes the prompts a dispatched role showed under an owner session already in bypass mode is not established.

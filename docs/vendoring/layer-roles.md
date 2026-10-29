### VEN-ROLE-1 — A stack layer declares the roles it ships in a manifest file at its root
- **kind:** req

The manifest is the file `layer.json` at the root of the layer directory (`stack/<name>/layer.json`). A layer without that file ships no roles. The manifest is an ordinary file of the layer: it is vendored to `.claude/stack/<name>/layer.json` and covered by the manifest hashes and the drift guard like every other layer file.
Core roles are never declared in it; they come from `core/` alone.

### VEN-ROLE-2 — The layer manifest is a JSON object whose `roles` key lists one entry per shipped role
- **kind:** req
- **depends:** VEN-ROLE-5

The file is one JSON object. Its `roles` key is an array of role entries; an absent `roles` key, or an empty array, means the layer ships no roles.
A file that is not valid JSON, or whose top level is not an object, or whose `roles` is not an array of objects, is refused (VEN-ROLE-5).

### VEN-ROLE-3 — A role entry names the role and the layer files that make it up
- **kind:** req
- **depends:** MCP-LROLE-1

An entry has the string fields `name`, `skill`, `agent` and `patterns`, all required, and `hook` and `tools`, optional (`tools` is the MCP tool-set declaration of MCP-LROLE-1). `name` matches `[a-z][a-z0-9-]*` and is the role name used for the skill directory, the agent file and the `project_patterns.md` file.
`skill`, `agent`, `patterns` and `hook` are paths relative to the layer root, each naming a regular file that exists in the layer at the pinned tag. `skill` is the role contract, `agent` the dispatch definition, `patterns` the template of the project-owned `project_patterns.md`, `hook` the write-boundary hook.

### VEN-ROLE-4 — Keys of the manifest that the role mechanism does not own are ignored and kept
- **kind:** req
- **depends:** VEN-ROLE-3

A top-level key other than `roles`, and an entry key other than the four fields, `hook` and `tools` of VEN-ROLE-3, is neither an error nor interpreted by the role mechanism; the file is read, never rewritten, so such keys reach the consumer unchanged.
The manifest is the single declaration of what a layer contributes; no second manifest exists.

### VEN-ROLE-5 — An invalid manifest, entry or declared file is refused before anything is written
- **kind:** req
- **depends:** VEN-BOOT-12, VEN-ROLE-2, VEN-ROLE-3, VEN-ROLE-8, VEN-ROLE-18, VEN-ROLE-19, MCP-LROLE-3

For every selected layer, `bootstrap.sh` checks in its preflight (before the first byte is written to the target) that the manifest parses (VEN-ROLE-2), that each entry has its required fields with a valid `name` (VEN-ROLE-3), that every path obeys the path rules and no file is named twice (VEN-ROLE-18), that every file an entry names exists at the pinned tag, that a `hook` is of a supported kind (VEN-ROLE-19) and is wired in the `agent` frontmatter exactly as VEN-ROLE-8 requires, and that a `tools` declaration is valid (MCP-LROLE-3).
A violation stops the run with a message that names the layer, the entry and the offending field or path, and leaves the target untouched.

### VEN-ROLE-6 — A role name that is already taken is refused before anything is written
- **kind:** req
- **depends:** VEN-ROLE-5

The role name of an entry must differ from every core role name (architect, coder, devops, qa, reviewer, runner, tech-writer), from the name of every other entry of the same layer and from every role name of every other selected layer. A collision stops the run in the same preflight as VEN-ROLE-5, naming the role and both owners (core, or the layer and its manifest), and leaves the target untouched.

### VEN-ROLE-7 — A layer role's skill, agent and patterns template are installed where a core role's are, only while the layer is selected
- **kind:** req
- **depends:** VEN-BOOT-15, VEN-BOOT-18

For each entry of a selected layer, `skill` lands at `.claude/skills/<name>/SKILL.md`, `agent` at `.claude/agents/<name>.md` and `patterns` at `.claude/templates/project_patterns/<name>.md`, with the VENDORED header and byte-for-byte content rules of any vendored file.
Each of these files is installed at its destination only: it is not also copied under `.claude/stack/<layer>/`, so it has one line in `.claude/instructions.yml`. A layer that is not selected installs none of them.

### VEN-ROLE-8 — A layer role's hook is vendored with the layer and wired only in its own agent definition's frontmatter, never in settings.json
- **kind:** req
- **depends:** VEN-ROLE-7, VEN-ROLE-19, TOOL-HOOKS-15

The `hook` file stays at its layer path, vendored as an ordinary layer file (`.claude/stack/<layer>/<path>`). It is wired as a `hooks.PreToolUse` entry in the YAML frontmatter of the role's installed agent definition (`.claude/agents/<name>.md`), with the matcher `Write|Edit|MultiEdit|NotebookEdit` and the command of VEN-ROLE-19. Claude Code runs a subagent's frontmatter hooks only while that subagent is active, so the guard binds the layer role alone: a write by the main session or by any other role is not seen by it, which a `.claude/settings.json` entry cannot guarantee (a settings hook fires in every session, and a hook cannot tell the active role, TOOL-HOOKS-15).
`bootstrap.sh` writes no layer-role hook into `.claude/settings.json`, and a re-vendor removes from it any entry an earlier version wrote for such a hook (identified by its vendored hook path), leaving every other entry and key. An entry without `hook` wires nothing.

### VEN-ROLE-9 — The project_patterns.md of a layer role is seeded once from the installed template
- **kind:** req
- **depends:** VEN-SEED-1, VEN-SEED-3, VEN-SEED-5

For every role of a selected layer the seeding step treats `.claude/templates/project_patterns/<name>.md` exactly as it treats a core role's template: the target `.claude/skills/<name>/project_patterns.md` is written only when absent, with the header and fill-in preamble stripped, and is outside the manifest hashes.
No `project_patterns.md` is seeded for a role whose layer is not selected.

### VEN-ROLE-10 — Deselecting a layer on a re-vendor removes its role's vendored files, including the agent definition that carries the hook entry, but keeps the seeded patterns file
- **kind:** req
- **depends:** VEN-BOOT-6, VEN-SEED-6, VEN-ROLE-7, VEN-ROLE-8

A re-run whose layer set does not contain the layer removes the role's skill, agent, patterns template and hook files through the ordinary pruning of files the new set does not vendor; the hook entry lives in the agent definition (VEN-ROLE-8), so it goes with that file. A stale `.claude/settings.json` entry for the role's hook from an earlier version is removed too; entries of other hooks stay.
The seeded `.claude/skills/<name>/project_patterns.md` is project-owned (VEN-SEED-6) and is left in place; the run reports that it remains.

### VEN-ROLE-11 — The drift guard tracks every installed layer role file like any vendored file
- **kind:** req
- **depends:** VEN-SYNC-4, VEN-ROLE-7

The skill, agent, patterns template, hook and the manifest of a selected layer are listed with their hashes in `.claude/instructions.yml`. A hand edit of one, its deletion, or an extra file under a role's vendored paths that the manifest does not list fails the drift guard exactly as it does for a core file.
The seeded `project_patterns.md` is not listed and is not guarded.

### VEN-ROLE-12 — A re-run at the same tag with the same layers changes nothing about the layer roles
- **kind:** req
- **depends:** VEN-BOOT-17, VEN-ROLE-7, VEN-ROLE-8

Role files (the agent definitions with their frontmatter hook entries included) and `.claude/settings.json` are byte-identical after a second run, and the second run seeds nothing and reports no role change.

### VEN-ROLE-13 — The role set of a project is the core roles plus the roles declared by its selected layers
- **kind:** req
- **depends:** VEN-ROLE-1

Every place that iterates over roles for installation or for a check reads that set and carries no list of role names.
A role added to `core/` or declared by a selected layer is covered by all of them without editing any of them.

### VEN-ROLE-14 — Which layers count as selected depends on where the enumeration runs
- **kind:** req
- **depends:** VEN-ROLE-13, VEN-BOOT-5

In a consumer the selected layers are those recorded in the `# layers:` line of `.claude/instructions.yml`, and the manifests are the vendored `.claude/stack/<layer>/layer.json` files. In a check of this repository's source tree every layer directory with a manifest counts as selected.
A check never reads the manifest of a layer that is not selected.

### VEN-ROLE-15 — check-hooks-wired expects the hook of every selected layer role in that role's agent frontmatter
- **kind:** req
- **depends:** VEN-ROLE-8, VEN-ROLE-13

`check-hooks-wired` adds the `hook` files of the selected layers' roles to the hooks it expects, looks for each in the frontmatter `hooks.PreToolUse` commands of that role's installed agent definition (`.claude/agents/<name>.md`; in this repository's source tree, the `agent` file of the manifest) and not in `.claude/settings.json`, and reports an expected one that is missing from that frontmatter or from disk with the same findings it gives a core hook. A settings.json command that names a layer role's hook is itself a finding: it would bind every session.

### VEN-ROLE-16 — A project that selects no layer with roles gets the same vendored files, hashes, seeded files and settings.json as without layer-role handling
- **kind:** req
- **depends:** VEN-ROLE-13

For a layer set none of whose layers ships roles, the vendored file set, the manifest hashes, the seeded files and the settings.json content are identical to the output without any layer-role handling.
The seven core roles are installed, seeded, drift-checked and checked as any role without a layer.

### VEN-ROLE-17 — The routing rows of a layer role are ordinary rows of the layer's index.md
- **kind:** info
- **depends:** VEN-SEAM-5

A layer that ships a role routes its on-demand text through the same `index.md` table every role's start already reads, using the role's name in the `role` column. The manifest does not duplicate those rows, and a layer role reads the index of every selected layer exactly as a core role does.

### VEN-ROLE-18 — A manifest path is a normalized forward-slash path inside the layer and a file is named at most once
- **kind:** req
- **depends:** VEN-ROLE-3

Each of `skill`, `agent`, `patterns` and `hook` is a non-empty string that is relative, uses `/` as the only separator (no backslash) and is already normalized: no `.` or `..` segment, no empty segment, no trailing `/`. A path that is absolute or leaves the layer directory is refused.
One layer file is named by at most one field of one entry across the whole manifest: the same path under two fields, or under two entries, is refused.

### VEN-ROLE-19 — A hook is a node script or a bash script, run by the interpreter its extension selects
- **kind:** req
- **depends:** VEN-ROLE-3

The `hook` path ends in `.cjs`, `.js` or `.mjs` (run with `node`) or in `.sh` (run with `bash`); any other extension is refused.
The wired command is the interpreter followed by the double-quoted vendored hook path rooted at `$CLAUDE_PROJECT_DIR`.

### VEN-ROLE-20 — The layer author writes the frontmatter hook entry, the preflight verifies it, and the entry runs only after workspace trust
- **kind:** req
- **depends:** VEN-ROLE-5, VEN-ROLE-8, VEN-ROLE-11, VEN-ROLE-19

The entry is written by the layer author in the layer's own `agent` file; `bootstrap.sh` neither generates it nor edits the installed copy, which stays the layer file plus the VENDORED header, so the drift hash of VEN-ROLE-11 covers exactly the bytes the author wrote. The bootstrap preflight (VEN-ROLE-5) verifies that, for an entry with `hook`, the `agent` frontmatter carries exactly one `PreToolUse` entry and that its command is the one VEN-ROLE-19 yields for that `hook`; a missing, extra or different entry stops the run before anything is written.
Claude Code runs the frontmatter hooks of a project subagent only after the workspace trust dialog has been accepted; in a workspace that has not accepted it the write boundary is not enforced (docs: code.claude.com/docs/en/sub-agents, code.claude.com/docs/en/hooks, "Hooks in skills and agents").


### VEN-ROLE-21 — The preflight reads the agent frontmatter in YAML block style only and refuses a flow-style hooks value
- **kind:** req
- **depends:** VEN-ROLE-20

To verify the entry of VEN-ROLE-20 the preflight reads the `hooks` key of the `agent` frontmatter in block style only: `hooks:` followed by an indented `PreToolUse:` key whose value is a `- ` list. A `hooks` or `PreToolUse` value written in flow style (for example `hooks: {PreToolUse: [...]}` or `PreToolUse: [...]`), or not as a `- ` list, is refused like a wrong entry, before anything is written.
The refusal is deliberate: an entry the preflight cannot read is never taken for absent, and no guess is made at flow-style YAML, although it is valid YAML.

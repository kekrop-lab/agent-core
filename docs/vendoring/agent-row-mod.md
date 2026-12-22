### VEN-ROW-1 — A shipped mod lands in its own folder under the consumer's .claude/skills/
- **kind:** req
- **depends:** TOOL-ROW-1, VEN-BOOT-4

Every file of `tooling/mods/<name>/` is vendored to `.claude/skills/<name>/<same relative path>`, the hidden `.claude-plugin/` folder included, and nothing lands under `.claude/tooling/mods/`. The mods are part of the tooling layer, so every consumer receives them. The shipped mod is `agent-row`.

### VEN-ROW-2 — A file of a shipped mod is vendored under the same guarantees as any other vendored file
- **kind:** req
- **depends:** VEN-ROW-1

Each file of a mod is listed in the manifest, so the drift guard reports a hand edit or a deletion of it and the write fence denies a write to it. A file that leaves the source is removed from the consumer as a stale vendored file by the next sync, and a folder the removal empties goes with it.

### VEN-ROW-3 — A mod file gets the VENDORED header its file type allows and stays loadable
- **kind:** req
- **depends:** VEN-ROW-1, VEN-BOOT-18

A `.mjs` file carries the header as a `//` comment line. A JSON file carries no header and no comment and arrives byte for byte. Every vendored file of a mod can be loaded as it lies on disk.

### VEN-ROW-4 — The folder of a shipped mod is not a role
- **kind:** req
- **depends:** VEN-ROW-1

A mod's folder under `.claude/skills/` is never taken for a role: no `project_patterns.md` is seeded into it, `layer-roles.cjs` does not list it among the roles, `/onboard` asks nothing about it and the reference checks do not treat it as a role.

### VEN-ROW-5 — A sync refuses to take over a mod folder that the previous manifest does not list
- **kind:** req
- **depends:** VEN-ROW-1

When the target holds a `.claude/skills/<name>/` folder for a shipped mod `<name>`, or a dangling symlink of that name, and the previous manifest lists no file under it, a first sync without a manifest included, `bootstrap.sh` stops in the preflight before anything is written. The message names the folder and the way out, renaming it. Nothing in that folder is overwritten.

### VEN-ROW-6 — The drift guard leaves a consumer's own mod folder alone
- **kind:** req
- **depends:** VEN-ROW-1

A folder directly under `.claude/skills/` is a consumer's own mod when it holds a tracked `.claude-plugin/plugin.json` and the manifest lists no file under it. Such a folder is project-owned as a whole: the drift guard reports none of its files.

### VEN-ROW-7 — An unlisted file in a shipped mod's folder or in a role's folder is still reported
- **kind:** req
- **depends:** VEN-ROW-6, VEN-SYNC-4

The exemption of VEN-ROW-6 applies to no folder that holds a listed file. A foreign tracked file inside a shipped mod's folder is drift, and so is an unlisted file in a role's folder that no other rule makes project-owned, also when such a folder holds a `.claude-plugin/plugin.json`.

### VEN-ROW-8 — A consumer switches the shipped mod off in its settings and a sync never changes that choice
- **kind:** req
- **depends:** VEN-ROW-1

The choice is `"enabledPlugins": {"agent-row@skills-dir": false}` in `.claude/settings.json` or `.claude/settings.local.json`; `claude plugin disable agent-row@skills-dir --scope project` writes it into the former.
`bootstrap.sh` never writes, changes or removes that key, whatever its value. The mod's files are vendored whether or not it is switched off, so a mod switched off stays off over every sync.

### VEN-ROW-9 — A consumer customizes the row by an own status line command or by an own mod in place of the shipped one
- **kind:** info
- **depends:** TOOL-ROW-25, TOOL-ROW-29, VEN-ROW-6, VEN-ROW-8

Two ways:

1. keep an own `subagentStatusLine` command, whose rows win for as long as Claude Code supports the key;
2. switch the shipped mod off and bring an own mod. The shipped one may be copied as a start, under another folder name and another mod name.

### VEN-ROW-10 — A sync removes a subagentStatusLine key only when its command is exactly the shipped one
- **kind:** req
- **depends:** VEN-ROW-1

`bootstrap.sh` removes the top-level `subagentStatusLine` of `.claude/settings.json` only when its command is exactly `node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/subagent-status-line.cjs"`; the script it names is not shipped. Every other key survives.
Any other command is the consumer's own and stays as it is, also one that mentions the script at that path among other things. `bootstrap.sh` never adds or sets the key.

### VEN-ROW-11 — The sync summary reports a removed status line key once and a kept command naming the script every time
- **kind:** req
- **depends:** VEN-ROW-10

The run that removes the key says so in its summary, once; a further run has no key to remove, reports no removal and changes nothing.
Every kept command that names `subagent-status-line.cjs` is reported with the hint that the script is not shipped. A kept command that does not name it is not reported.

### VEN-ROW-12 — The shipped row needs a recent Claude Code, a trusted folder and a session started in the repository root
- **kind:** info
- **depends:** TOOL-ROW-2, VEN-ROW-10

A consumer sees the shipped row with:

1. Claude Code 2.1.326 or later;
2. a trusted folder, the mod loading in the very session that trusts it;
3. a session started in the repository root.

On an older version, or in a session started elsewhere, the engine's default row stands; an untrusted folder starts no interactive session at all. A consumer without an own command has no `subagentStatusLine` key after a sync and gets no deprecation notice for it.

### VEN-ROW-13 — Running the shipped mod leaves nothing for git or the drift guard to report
- **kind:** info
- **depends:** VEN-ROW-1, VEN-SYNC-4

In a project Claude Code writes no file into the mod's folder, also when a mod file is saved during a session, so no ignore entry is needed for it.
The hot reload used while authoring a mod writes `.claude-plugin/types/` with its own `.gitignore` of `*`, so that folder is neither in `git status` nor among the tracked files the drift guard compares.

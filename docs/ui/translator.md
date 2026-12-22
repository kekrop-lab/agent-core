### UI-TRN-1 — The Translator is a role shipped by `stack/ui`, installed with the layer and absent without it
- **kind:** req
- **depends:** UI-LAY-1, VEN-ROLE-3, VEN-ROLE-7, VEN-ROLE-9, VEN-ROLE-10

The layer declares the role `translator` in the `roles` key of its manifest `stack/ui/layer.json` with the fields of VEN-ROLE-3, so the skill, the agent definition and the `project_patterns.md` template land where a core role's do (VEN-ROLE-7) and `project_patterns.md` is seeded once (VEN-ROLE-9).
A project that does not select `stack/ui` has none of them; deselecting the layer removes them and keeps the seeded `project_patterns.md` (VEN-ROLE-10). The domain glossary sources and the references to official translations of the project's subject area are project specifics and live in that seeded file, not in the layer.

### UI-TRN-2 — The Translator is a role of its own and not a duty of the Tech-Writer
- **kind:** info
- **depends:** UI-TRN-1, UI-TRN-6

Translation of interface text is the discipline of an external writer: it uses official translations of the project's subject area, a glossary and a tone, and it has its own write boundary (UI-TRN-6). The Tech-Writer's scope (documentation text in code and `docs/`) is unchanged by the layer.

### UI-TRN-3 — The Translator holds the MCP tool set of the Tech-Writer
- **kind:** req
- **depends:** UI-TRN-1, MCP-LROLE-1, MCP-LROLE-2, MCP-LROLE-16

The manifest entry declares `tools` as `{"like": "tech-writer"}` with no `add` and no `remove`, so by reference (MCP-LROLE-2) the Translator is granted exactly the tools the policy grants the Tech-Writer, now and after a change of that set.
Its agent definition grants the tools of its own server only (MCP-LROLE-16).

### UI-TRN-4 — The Translator stamps the banner `[Claude Log | Translator]`
- **kind:** req
- **depends:** UI-TRN-1, MCP-LROLE-17

The role stamps exactly this banner, the spelling MCP-LROLE-17 derives from the role name `translator`, as the manifesto's Silent Mode rule requires of every role, so the one-session-one-role gate recognises it. Its skill carries no banner line of its own.

### UI-TRN-5 — The layer's index routes the Translator's on-demand text with the role name `translator`
- **kind:** req
- **depends:** UI-TRN-1, VEN-ROLE-17

The routing rows for the role are ordinary rows of `stack/ui/index.md` whose `role` column is `translator`; the locale text `locale.md` of the layer is routed to it. The manifest repeats none of them.

### UI-TRN-6 — The Translator may write only locale files and glossary files
- **kind:** req
- **depends:** UI-TRN-1, UI-LOC-2, UI-TRN-10, UI-TRN-12, UI-TRN-23, UI-TRN-26

A write by the Translator (the tools `Write`, `Edit`, `MultiEdit` and `NotebookEdit`) is allowed only when its target is a file under the directory `localeDir` of `.claude/ui-locale.json` (any depth, so namespace directories of the `namespaced` layout are inside), is exactly one of the paths in the `glossary` key of `.claude/ui-translator.json`, or lies in the temporary directory on the terms of UI-TRN-26.
Every other target is refused: code, mockups, tokens, `docs/`, configuration files (the two configs included) and every other path outside the repository.

### UI-TRN-7 — The boundary is a hook in the role's own agent definition, so no other role or session is affected
- **kind:** req
- **depends:** UI-TRN-6, VEN-ROLE-8, VEN-ROLE-20, VEN-ROLE-21

The layer manifest entry names the guard script as its `hook`, and the layer's `agent` file for `translator` carries, in YAML block style, the single `hooks.PreToolUse` entry that VEN-ROLE-20 and VEN-ROLE-21 require, with the matcher `Write|Edit|MultiEdit|NotebookEdit`.
`bootstrap.sh` writes nothing for it into `.claude/settings.json`, so a write by the main session, the Coder, the Tech-Writer or any other role is never seen by the guard. As VEN-ROLE-20 says, the guard is enforced only after the workspace trust dialog has been accepted.

### UI-TRN-8 — The guard blocks a refused write with one message and fails closed on a payload it cannot read
- **kind:** req
- **depends:** UI-TRN-6

The guard reads the hook payload from standard input and takes the target path from `tool_input.file_path` (`tool_input.notebook_path` for `NotebookEdit`). An allowed write exits 0 with no output.
A refused write blocks the tool call (exit code 2) with one line on standard error that names the refused path and the allowed locations. A payload that is not valid JSON, or that has no target path, is refused the same way, never allowed.

### UI-TRN-9 — A target path is compared after resolution against the project root, so a spelling trick does not pass
- **kind:** req
- **depends:** UI-TRN-6, UI-TRN-25, UI-TRN-26

The target is resolved to an absolute path against the project root, with `.` and `..` segments folded and, on a case-insensitive file system, compared without regard to case. A relative target and an absolute target of the same file are the same target.
The project root is the one defined by UI-TRN-25.
A target that resolves outside `localeDir` and every glossary path, and that UI-TRN-26 does not allow, is refused even if its spelling starts with an allowed one (`locales/../src/app.ts`, a sibling directory `locales-old/`).

### UI-TRN-10 — `.claude/ui-translator.json` is project-owned and has one required key, `glossary`
- **kind:** req
- **depends:** UI-LAY-1

`glossary` is an array of repo-root-relative paths with `/` separators, each a non-empty string that names one file; it may be empty, and an entry with a `..` segment, an absolute path, a backslash or a trailing `/` is invalid. The file is read, never written, by the layer; the project creates it.
Any other key is invalid, so a misspelt key never silently leaves the glossary unwritable.

### UI-TRN-11 — A missing or invalid `.claude/ui-translator.json` refuses every write of the Translator
- **kind:** req
- **depends:** UI-TRN-6, UI-TRN-8, UI-TRN-10

When the file is absent, unreadable, not a JSON object, lacks `glossary` or has an invalid value (UI-TRN-10), the guard blocks every write, locale files included, with one message that names the file and the reason. There is no default glossary and no partial allowance.
The Translator then stops and reports the missing configuration instead of writing; the fix is the project's.

### UI-TRN-12 — The locale directory is read from `.claude/ui-locale.json` with the check's own defaults
- **kind:** req
- **depends:** UI-TRN-6, UI-LOC-2

The guard reads `localeDir` (default `locales`, root-relative) from the file the locale check reads, so the check and the boundary cannot name different directories. An absent file means the default, and a missing `localeDir` key means the default too. Other keys of that file do not affect the guard.
A file or a `localeDir` that is unusable blocks every write; which forms are unusable is a separate fact.

### UI-TRN-13 — `kind::translation` follows `chore`
- **kind:** req
- **depends:** UI-TRN-1, VEN-KIND-2, VEN-KIND-4, VEN-KIND-11, VEN-KIND-13

The manifest `kinds` entry is named `translation` with `follows` set to `chore`: a translation Task adds no fact, so the `stack/docs` layer treats it as a `chore` (same merge-gate legs except `chore-no-behaviour-change`, no Facts-field admission, VEN-KIND-4). The label stays `kind::translation` and exists in a project only while `stack/ui` is selected (VEN-KIND-11, VEN-KIND-13).
A change that needs a new or changed fact is not a translation Task; it is a `feature` or `change`.

### UI-TRN-14 — The route of `kind::translation` is the Translator, then the Reviewer
- **kind:** req
- **depends:** UI-TRN-13, VEN-KIND-3, VEN-KIND-6

The entry's `route` is `["translator", "reviewer"]`. Both roles exist while `stack/ui` is selected (VEN-KIND-6), no doc-first stage is listed (VEN-KIND-3), and the Architect reads the route when dispatching.

### UI-TRN-15 — The Translator owns the key catalogue and names each new key by the project's convention
- **kind:** req
- **depends:** UI-TRN-6, UI-LOC-13

Adding, renaming and removing a key in the locale files is the Translator's work, in every locale at once. The naming convention is declared in the project's `project_patterns.md`; the Translator follows it and, where none is declared, asks instead of inventing one.
Changing the code that uses a key is not in its write boundary (UI-TRN-6); a key name it needs in the code is reported to the role that owns the code.

### UI-TRN-16 — The Translator reports a new text that duplicates an existing key in meaning
- **kind:** req
- **depends:** UI-TRN-15, UI-LOC-13

Before adding a key the Translator compares the new text with the catalogue of the source locale and reuses a key whose meaning is the same or says why a separate key is needed (a different context or tone). This is a judgment on meaning, which the locale check does not make.

### UI-TRN-17 — Terminology comes from the glossary, and an official translation of the subject area wins over a free one
- **kind:** req
- **depends:** UI-TRN-1, UI-TRN-6, UI-TRN-10

The Translator reads every file named in `glossary` before translating and renders a term in the way the glossary fixes. Where the project's subject area has an official translation of a term and the glossary or the references in `project_patterns.md` give it, that translation is used; a term with neither is added to the glossary with its proposed rendering (a glossary file is inside the boundary, UI-TRN-6).
The format of a glossary file is the project's; the layer reads none.

### UI-TRN-18 — Plural forms follow the language of each locale
- **kind:** req
- **depends:** UI-LOC-8, UI-LOC-13

For a text with a count the Translator writes the plural group of UI-LOC-8 with an `_other` form and every other form the language of that locale needs, which the check does not verify. A locale with fewer or more forms than the source locale is correct when it is complete for its own language.
A placeholder of the source text is kept in every form and every locale.

### UI-TRN-19 — Every locale the project declares is kept complete in the same change
- **kind:** req
- **depends:** UI-LOC-2, UI-LOC-3, UI-LOC-9, UI-LOC-13, UI-LOC-15

The locales are the ones present in `localeDir` (UI-LOC-3, UI-LOC-15); a change to the source locale gets its translation into each of them in the same Task. A locale it cannot translate responsibly is reported, never filled with the source text unannounced.

### UI-TRN-20 — Mechanical key checks are left to the CI locale check
- **kind:** info
- **depends:** UI-LOC-12, UI-LOC-13

Missing and unused keys and locale parity are decided by the job `ui-locale-check`, not by the Translator; the role runs `ui-locale.cjs check` to see them and does not re-implement them in prose or by hand.
What the role judges is what UI-LOC-13 leaves with it: the wording, the key name, a duplicate in meaning, a placeholder and a plural form.

### UI-TRN-21 — The hook judges the file-writing tools only, so a shell command is not fenced
- **kind:** info
- **depends:** UI-TRN-7

The hook covers the calls of the file-writing tools its matcher names (Write, Edit, MultiEdit and NotebookEdit) and nothing else. A write made by a shell command the Translator runs, or by git, is not judged by it and not blocked.
The role's rule forbids a shell write: the Translator creates and changes files with the file-writing tools only. A Reviewer check of the merge request's diff catches a breach (the next fact).

### UI-TRN-22 — A reviewer row of the layer's index routes a translation merge request to the check that its diff stays inside the Translator's write set
- **kind:** req
- **depends:** VEN-ROLE-17, UI-TRN-6, UI-TRN-21

`stack/ui/index.md` carries one on-demand row for the role `reviewer` whose trigger is the merge request of a `kind::translation` Task; the layer has no other reviewer row for the locale text. It routes the Reviewer to a section of `locale.md` whose first check is: every path the diff touches lies inside the Translator's allowed write set, that is a file under the locale directory (`localeDir` of `.claude/ui-locale.json`) or one of the glossary paths of `.claude/ui-translator.json`.
This is the backstop for the shell writes the hook does not judge. No core file is edited for it.

### UI-TRN-23 — A `localeDir` that is unusable makes the guard refuse every write
- **kind:** req
- **depends:** UI-TRN-12, UI-LOC-2

The guard refuses every write, with one message naming `.claude/ui-locale.json` and the key, when the file is unreadable or not a JSON object, or when `localeDir` is any of: not a string; empty; absolute (a leading `/` or a drive letter); containing a backslash; containing a `..` segment that leaves the repository; or equal to the repository root after normalization (`.`, `./`, `locales/..`).
A boundary that opens on a configuration error is no boundary: a root-equal or escaping directory would put the whole repository, or files outside it, inside the allowed set.

### UI-TRN-24 — The agent's harness tool list includes Write, and the hook bounds every use of it
- **kind:** req
- **depends:** UI-TRN-7, UI-TRN-6

The `tools` list of the Translator's agent definition names `Read`, `Write`, `Edit`, `Bash`, `Grep`, `Glob` and the MCP server of the role. `Write` is in it so that the role can create a new locale file; every call of `Write` and `Edit` passes through the hook of the write boundary.

### UI-TRN-25 — The write-boundary project root is the top of the role's own git working tree, found from the payload cwd
- **kind:** req
- **depends:** UI-TRN-6

The project root is the top of the git working tree that contains the `cwd` of the hook payload: the nearest ancestor directory (the `cwd` itself included) that holds a `.git` entry, a directory or a file, so the role's own checkout, a linked worktree included, is its root. A payload without a usable `cwd` falls back to `CLAUDE_PROJECT_DIR`, else the process working directory; a `cwd` with no `.git` ancestor is itself the root. The root is never derived from the target, and the Translator's layer configuration is read from that same root: a target in another checkout (the main checkout, for a Translator dispatched into a worktree) is outside the boundary and refused.

### UI-TRN-26 — The guard allows a scratch file in the temporary directory on the same terms as the Designer's hook
- **kind:** req
- **depends:** UI-TRN-6, UI-TRN-8, UI-TRN-11, UI-TRN-23, UI-DSG-132, UI-DSG-133

The role is told to keep scratch output outside the repository, so the Translator's guard also allows a target in a temporary directory that lies in no git working tree, on the terms of UI-DSG-132 and with the directories and path resolution of UI-DSG-133, symlinks included for this allowance. It reads no new config key. A missing or invalid configuration (UI-TRN-11, UI-TRN-23) and an unreadable payload (UI-TRN-8) still refuse every write.

### UI-TRN-27 — The Translator's instructions say that a scratch script is written with Write into the temporary directory and run with one plain command
- **kind:** req
- **depends:** UI-TRN-21, UI-TRN-26, UI-DSG-134

The Translator's role text says about a scratch script what the Designer's says (UI-DSG-134): written with Write into the temporary directory, outside any git working tree, the directory obtained and the script run in the same way. It says that such a script creates and changes no file of the repository, which stays the work of the file-writing tools (UI-TRN-21).

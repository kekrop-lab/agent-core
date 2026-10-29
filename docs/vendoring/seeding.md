### VEN-SEED-1 — Seeding writes a project-owned file only when its destination does not exist
- **kind:** req

An existing destination is reported and left byte-for-byte alone, never overwritten, because a consumer's filled-in tracker id, agent identities and recorded deviations are irreplaceable by anything the script knows. This runs after vendoring, whatever `--layers` says.

### VEN-SEED-2 — bootstrap.sh seeds the project-owned seam, config and import files from vendored templates
- **kind:** info

Seeded from the just-vendored `.claude/templates/`: `.claude/workflow_overrides.md` (ships as "no deviations"), `.claude/project_params.md` (to be filled in; a role HALTs on a value still in `<...>` form), `.worktreeinclude` (repository root), `.claude/mcp-gitlab-config.json` (the project's machine-readable MCP config, mandatory at every MCP server's startup, with `<...>` values to fill in), `.claude/AGENTS.md` (answer Part 2 section 1) and one `.claude/skills/<role>/project_patterns.md` per vendored role (seven files).
Seeded only with their layer selected: `.claude/module-lifecycle_overrides.md` (modules layer; ships as "no deviations") and `.claude/docs-facts.json` (docs layer; contract defaults, set `testPaths` and migrate `docs/` in the same merge request because the CI job is blocking). The root `CLAUDE.md` is written directly.

### VEN-SEED-3 — Seeded copies drop the VENDORED header and the template's fill-in preamble
- **kind:** req

The seeded copy belongs to the consumer, so the VENDORED header is stripped. `.claude/AGENTS.md` also loses everything above the first standalone `---` line; each `project_patterns.md` loses everything between its H1 and the first `##` heading, and its ` (TEMPLATE)` H1 suffix is dropped.
`.worktreeinclude` carries the `# `-comment form of the header, which is stripped the same way.

### VEN-SEED-4 — The root CLAUDE.md is written as a fixed import and an existing one is never merged
- **kind:** req

`CLAUDE.md` at the repository root has no template: it is written directly as the fixed two-line import that loads `.claude/AGENTS.md`. When it already exists it is left alone and the script prints a reminder to add the `@.claude/AGENTS.md` import by hand; merging into an existing memory file is the consumer's call.

### VEN-SEED-5 — A missing or malformed template is skipped, never seeded broken
- **kind:** req

A template that is absent (its layer not selected, or the pinned tag predates it) is skipped silently. A role-patterns or `AGENTS.md` template that is present but lacks its expected preamble boundary (H1 plus `##` for a role file, a standalone `---` line for `AGENTS.md`) is skipped with a warning, because the never-overwrite rule would lock a broken file in place.

### VEN-SEED-6 — Seeded files are not listed in the manifest and so are outside the drift guard
- **kind:** req
- **depends:** VEN-PFILE-6

None of the seeded project-owned files appears in `instructions.yml`; editing them is what they are for.
A project-owned file that a layer asks the consumer to create, rather than seeding it, is declared in the layer manifest and is likewise unlisted and unguarded (VEN-PFILE-6).

### VEN-SEED-7 — A worktree needs a .worktreeinclude to get git-ignored files such as agent_config.md
- **kind:** info

`git worktree add` copies tracked content only, so a role dispatched into a worktree loses `.claude/agent_config.md` and silently falls back to English unless the harness is told to copy it. `bootstrap.sh` seeds `.worktreeinclude` (listing `.claude/agent_config.md`) through the same never-overwrite mechanism; it is not a regenerated managed block, because its content (which git-ignored files a project keeps) is project-owned data.
Never list `.claude/secrets/`: a role resolves its own PAT from the main checkout through `git`.

### VEN-SEED-8 — .worktreeinclude is a root path list in .gitignore syntax read live from the main working tree
- **kind:** info

Syntax matches `.gitignore`: a `#` line is a comment, a blank line is skipped, a bare glob matches by name anywhere, a path ending in `/` copies that directory, a plain relative path copies that one file and creates missing intermediate directories. The list is read from the current contents of the main working tree at worktree-creation time, so an uncommitted edit takes effect and the files named need not be tracked.
The copy inside the new worktree is an ordinary tracked file of the commit it is based on and may differ. A symlink entry, and an entry whose destination escapes the worktree through a committed symlink, are skipped. A project without one must copy the git-ignored files its roles read before dispatching.

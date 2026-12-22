### VEN-BOOT-1 — bootstrap.sh vendors the selected layers from a pinned tag into a consumer's .claude directory
- **kind:** info

`bootstrap.sh` (repository root, bash) is the entry point for reuse by instruction: `./bootstrap.sh --target <path-to-consumer-repo> --tag <tag> [--layers stack/java]`.
It stamps each vendored file with the VENDORED header (except `.txt` hook payloads) and writes a checksum manifest the consumer's own CI verifies without talking to this repository. `bootstrap.sh` itself is not vendored: the vendored content always comes from the pinned tag, and so does `tooling/apply.sh`.

### VEN-BOOT-2 — The flag set, the manifest format and the vendored destination paths are public API
- **kind:** info

An incompatible change to any of them, one that makes an existing consumer's re-vendor fail, is a major version bump, never a quiet one. No existing invocation and no existing manifest `# layers:` line may stop working.

### VEN-BOOT-3 — A missing --target or --tag, or an unknown argument, stops bootstrap.sh before anything is written
- **kind:** req

`--target` (the consumer working copy; its `.claude/` is created or updated in place) and `--tag` are required. A missing one, a target directory that does not exist, or an unknown argument exits with an `ERROR:` line. `-h` / `--help` prints the usage block and exits.

### VEN-BOOT-4 — core and tooling are always vendored and --layers only adds stack layers
- **kind:** req

`--layers` is a comma-separated list, optional on every run, first run included. Naming `core` and/or `tooling` explicitly stays accepted and is deduplicated, so an invocation or manifest `# layers:` line written for an earlier version keeps working.
The layer-existence preflight covers the implicit `tooling` on every run, so a tag predating that layer is rejected rather than producing a consumer with no drift guard and no hooks.

### VEN-BOOT-5 — An omitted or empty --layers reads the stack selection from the manifest
- **kind:** req

When `--layers` is omitted or empty, the stack selection is read from the target's existing `.claude/instructions.yml` `# layers:` line, so a trampoline needs nothing but `--target` and `--tag`.

### VEN-BOOT-6 — An explicit --layers is the full wanted set and a layer left out of it is pruned
- **kind:** req

Passing `--layers` on a re-sync adds a stack layer and equally drops one: a currently-vendored layer left out of the value is pruned with its vendored files. Dropping the last stack layer takes `--layers core,tooling` (`--layers core` is the same after deduplication), because an empty value means read the manifest, never the empty set.
The manifest keeps recording the full effective set, the two implicit layers included.

### VEN-BOOT-7 — Vendoring reads from the ref --tag names, which must resolve in --source and carry every selected layer
- **kind:** req

`--tag` must resolve in `--source` (checked with `git rev-parse <value>`); otherwise bootstrap.sh fails with `ERROR: tag '<tag>' not found in <source>`. A selected layer that is empty or absent at that ref fails with `ERROR: layer '<layer>' is empty (or does not exist) at tag ...` and nothing is written.
The code accepts any ref that resolves, not only a tag; the documented practice is a pinned tag, so what a consumer runs under changes only by a deliberate re-run.

### VEN-BOOT-8 — --source names the agent-core repository and is used only to read the tag's contents
- **kind:** info

`--source` is an existing directory holding a working copy (a linked worktree counts) or a bare clone, defaulting to the directory containing the script. An empty value is rejected rather than meaning the current directory.
Only the pinned tag's contents are read from it, never a checked-out file.

### VEN-BOOT-9 — The manifest's source URL never carries userinfo and never comes from the origin remote
- **kind:** req

`--source-url` is recorded on the manifest `# source:` line; it defaults to the repository's canonical clean URL. An `origin` remote can carry an embedded credential or a CI-only host alias, so it is never used. Any `user[:pass]@` userinfo is stripped from whatever is recorded, default or override, and bootstrap.sh refuses to write a URL that still carries userinfo.

### VEN-BOOT-10 — --mcp-host and --mcp-project-id are given together or not at all
- **kind:** req

They give the GitLab host and numeric project id for `.mcp.json` generation and take precedence over `project_params.md` section 1. Passing exactly one of the pair is a usage error. With neither, the values come from `project_params.md` section 1, and generation is skipped with an explanation when that file is absent or its values are still `<...>` placeholders.

### VEN-BOOT-11 — The remaining --mcp-* flags set environment keys on generated server entries
- **kind:** info

`--mcp-repo-label` sets `MCP_GITLAB_REPO_LABEL` (omitted: left as-is on existing entries, unset on new ones). `--mcp-secrets-dir` sets `MCP_GITLAB_SECRETS_DIR` (omitted: never set or touched; the default `.claude/secrets/gitlab` resolves in the main checkout and worktrees alike).
`--mcp-project-config` points `MCP_GITLAB_PROJECT_CONFIG` at a non-default path; the variable is set on every entry, defaulting to `.claude/mcp-gitlab-config.json`, with no opt-out. `--mcp-server-path` is the `args[0]` of a newly created entry only, never rewritten on an existing one; default `.claude/tooling/mcp-gitlab/supervisor.cjs`.

### VEN-BOOT-12 — The external toolchain is checked in one pass before the first byte is written
- **kind:** req

`git`, `bash`, `sha256sum` and `node` must all be on `PATH`; each missing one is reported on its own line with what it is needed for, and the run exits once at the end, so a machine missing two tools learns of both from one run. `curl` is probed but only warned about.
Missing tools are never installed: package managers under sudo are the wrong trust boundary for a script whose mandate is to write inside `--target` and nothing else.

### VEN-BOOT-13 — Wiring-marker and same-name-job conflicts in the target are hard stops that leave it untouched
- **kind:** req

Hard stops, each before any write: a `.gitlab-ci.yml`, `.gitattributes` or `.gitignore` with an agent-core begin marker but no end marker; a target `.gitlab-ci.yml` defining its own top-level `instructions-drift:` or `sync-instructions:` job outside the managed block; any fragment top-level key colliding with a key the target defines outside the managed block.

### VEN-BOOT-14 — CI fragments with an unnamespaced runnable job or a duplicate top-level key are refused in the preflight
- **kind:** req

Every runnable job in a selected layer's `ci/*.yml` must be namespaced `<layer-basename>-`; dot-prefixed hidden jobs and the global keywords `variables`, `default`, `workflow`, `include`, `stages` are exempt.
No two fragments, in one layer or across layers, may define the same top-level key (job, hidden job or global keyword): the splice is verbatim concatenation, so a second occurrence would silently replace the first once parsed. Refusal leaves the target untouched.

### VEN-BOOT-19 — A layer file whose path holds a backslash or a control character is refused in the preflight
- **kind:** req
- **depends:** VEN-BOOT-16

Hard stop before any write: a selected layer holding, at the tag, a file whose path contains a backslash or any control character (line feed, carriage return, tab, any other C0 byte, DEL). Such a name cannot be written to the `sha256sum` manifest `.claude/instructions.yml` (VEN-BOOT-16) identically across GNU and busybox `sha256sum`.
The run exits 1 with an `ERROR` naming the path and stating that nothing has been written; the target is left untouched. Any other name, non-ASCII and space included, is vendored under its real name and listed under it in the manifest.

### VEN-BOOT-15 — Files are read from the tag's git objects and copied to .claude with the core prefix stripped
- **kind:** req
- **depends:** VEN-ROW-1

Layer files are read from the tag's git objects without checking the tag out, so it is safe to run from any branch, even a dirty one. Destination is `.claude/<layer-path>` verbatim, with three carve-outs: the `core/` prefix is stripped, `tooling/commands/*` lands at `.claude/commands/`, the path Claude Code requires for slash-command discovery, and `tooling/mods/*` lands at `.claude/skills/` (VEN-ROW-1).

### VEN-BOOT-16 — The manifest is a sha256sum-compatible file that sha256sum -c --strict verifies
- **kind:** req
- **depends:** TOOL-ROOT-13

`.claude/instructions.yml` has `#`-prefixed header lines carrying the source repository, the pinned tag and the layer set (and, for a project whose layout file names a non-root application root, the one `# app-root:` line of TOOL-ROOT-13), and every other line is `sha256  path`, computed over each vendored file as it lies on disk, header included.
`sha256sum -c --strict .claude/instructions.yml` verifies it directly; no `yq` or `python` is needed anywhere, CI included.

### VEN-BOOT-17 — A re-run at the same tag is a byte-identical no-op
- **kind:** req

The wiring writers rewrite a file only when the result actually differs, and the seeding step writes nothing once every project-owned file exists.

### VEN-BOOT-18 — The VENDORED header lands on its own line at a fixed position and every other byte of the source arrives unchanged
- **kind:** req

The header follows the closing `---` of a frontmatter file, sits on line 2 of a file starting with a `#!` shebang, and is line 1 of any other file. A file that opens frontmatter and never closes it is delivered unstamped, byte for byte.
It is its own line even when the closing `---` or a lone shebang line is the file's last bytes with no trailing newline, and even when the last byte is a NUL.
Apart from that inserted line the destination equals the source byte for byte, a raw NUL byte included: the splice uses `head`, `tail`, `cat` and a bash read loop, never `awk`, which on the busybox userland of the CI `alpine` image turns a NUL into a line feed. Checked by byte comparison and sha256 against an expectation computed independently; the vendored `commit-identity-guard.cjs` source holds no NUL byte.

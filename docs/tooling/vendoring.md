### TOOL-VEND-1 — bootstrap.sh stamps each vendored file with a VENDORED header in that file's own comment syntax
- **kind:** req

`header_for()` selects by extension: `# ` for `.sh`, `.bash`, `.yml`, `.yaml`, `.conf` and `.worktreeinclude`; `// ` for `.js`, `.cjs`, `.mjs`, `.ts` and `.java`; `<!-- -->` for `.md` and `.xml`.
The one case selected by file name is a `Dockerfile` (the name alone or as the last path segment), which has no extension and gets `# `: a `#` line is an ordinary comment to the builder, and the vendored copy is built from its own directory. A shipped Dockerfile carries no `# syntax=` parser directive, which would have to stay first.
The header goes after a shebang line or a markdown frontmatter block when there is one, so a vendored script stays executable and a vendored `SKILL.md` keeps its frontmatter first.
A vendored `.xml` source carries no XML declaration, because a header stamped ahead of one would push the declaration off the first line and make the copy invalid XML.

### TOOL-VEND-2 — A .txt or .json file is vendored byte for byte with no header
- **kind:** req

A `.txt` hook payload is read verbatim into a live session's stdout, and no plain-text comment syntax stays invisible there. JSON has no comment syntax at all: stamping an HTML comment would make the shipped `.json` files invalid JSON in every consumer.
Both are hashed as they lie on disk into the manifest and covered by the drift guard, so nothing is lost; the header was informational only.
No `$comment` member is written into JSON, because it needs a JSON-aware writer on every run, while the script's dependency contract is stock POSIX tooling with no parser.

### TOOL-VEND-3 — An extension with no header_for case is vendored without a header and a warning, never with a guessed comment syntax
- **kind:** req

The default case prints no header and a stderr warning: `no header_for() case for <file> — vendored without a VENDORED header; add a case in agent-core`.
Guessing HTML-comment syntax is what produced the invalid vendored JSON, and a format that does not understand `<!-- -->` fails worse than not parsing: an nginx `.conf` stamped that way makes the daemon refuse to start on an "unknown directive".
Adding a vendored file of a new format means checking its comment syntax and adding its own case first.

### TOOL-VEND-4 — The executable bit is carried both on disk and in the target's git index
- **kind:** req

For files that have it at the tag, `bootstrap.sh` runs `chmod +x` and, when the target is a git working tree, `git add --chmod=+x` on those files in the target's index.
The second is needed on a `core.filemode=false` checkout (the default on a Windows clone), where git ignores the on-disk bit and a later `git add -A` would stage the file as non-executable.
Side effect on every platform: those files are left staged in the target's index.

### TOOL-VEND-5 — A sync prunes exactly the files the previous manifest listed that the new vendored set no longer contains
- **kind:** req
- **depends:** TOOL-CIFRAG-6

A path in the consumer's previous `.claude/instructions.yml` that the new set lacks (a file dropped or renamed between tags, or a whole layer removed from `--layers`) is deleted and reported as `Removed stale vendored file`.
The candidate set is the old manifest's path list, never a walk of `.claude/`, so nothing the consumer owns can be caught and the tree ends up matching the new manifest exactly.
This also prunes a dropped layer's CI job fragments (TOOL-CIFRAG-6): they are ordinary manifest files, with no special removal code.

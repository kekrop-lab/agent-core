# Maintainer internals

Detail that nobody needs to install or operate a consumer of agent-core — [`README.md`](../README.md)
and its reference companion [`reference.md`](reference.md) cover everything that does. This file is for
someone reading or changing `bootstrap.sh` itself; it is linked from the `reference.md` section its
content used to be part of, rather than duplicated there.

## Vendoring mechanics

Cut from `docs/reference.md`, `## bootstrap.sh — flag reference and mechanics`, "What it does,
mechanically."

The **VENDORED header** is written in each file's own comment syntax — an HTML comment for markdown, `#`
for shell, `//` for JavaScript — and placed after a shebang line or a markdown frontmatter block when
there is one, so a vendored script stays executable and a vendored `SKILL.md` keeps its frontmatter
first. One carve-out: a `.txt` hook payload (e.g. `tooling/hooks/architect-default.txt`) gets no header
at all, because that file is read verbatim into a live session's stdout (a SessionStart hook) and there
is no plain-text comment syntax that would stay invisible there — it is still hashed as-is into the
manifest and stays covered by the drift guard, so nothing is lost; the header was informational only.

The **executable bit** is carried across both ways for files that have it at the tag: a filesystem
`chmod +x`, and — when the target is a git working tree — an explicit `git add --chmod=+x` **in the
target's git index**. The second is needed on a `core.filemode=false` checkout (the default on a Windows
clone), where git ignores the on-disk bit and a later `git add -A` would stage the file as non-executable
regardless. Note the side effect: on every platform, those files are left **staged** in the target's
index.

It also **prunes**: any path listed in the consumer's previous `instructions.yml` that the new vendored
set no longer contains (a file dropped or renamed between tags, or a whole layer removed from `--layers`)
is deleted and reported. The candidate set is exactly the old manifest's path list — never a walk of
`.claude/` — so nothing the consumer owns can be caught by it, and the sync leaves a tree matching the
new manifest exactly.

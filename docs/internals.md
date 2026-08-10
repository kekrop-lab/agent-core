# Maintainer internals

Detail that nobody needs to install or operate a consumer of agent-core — [`README.md`](../README.md)
and its reference companion [`reference.md`](reference.md) cover everything that does. This file is for
someone reading or changing `bootstrap.sh` itself; it is linked from the `reference.md` section its
content used to be part of, rather than duplicated there.

## Vendoring mechanics

Cut from `docs/reference.md`, `## bootstrap.sh — flag reference and mechanics`, "What it does,
mechanically."

The **VENDORED header** is written in each file's own comment syntax — an HTML comment for markdown, `#`
for shell **and for YAML** (a layer's own `ci/*.yml` CI job fragment, see "CI job fragments" below — YAML
has no `<!-- -->` syntax, so the default HTML-comment case would land invalid YAML the instant such a file
is vendored), `//` for JavaScript — and placed after a shebang line or a markdown frontmatter block when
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
new manifest exactly. This is also what prunes a dropped layer's CI job fragments (`.claude/<layer>/ci/*.yml`,
see below): they are ordinary files of that layer, listed in the manifest like any other, so no
special-cased removal code exists for them.

## CI job fragments (`<layer>/ci/*.yml`)

Cut from `docs/reference.md`'s "Wiring" section, the part that is implementation detail rather than
consumer-facing behavior.

**Discovery.** `discover_ci_fragments()` walks `$LAYER_ARR` — the already-resolved, already-deduplicated
effective layer set (`core`, `tooling`, plus whatever `--layers` added) — and, for each layer, lists every
blob under `<layer>/ci/` at the pinned tag with `git ls-tree -r --name-only`, keeping only the ones that
are (a) named `*.yml` and (b) sit directly under `ci/` (a nested subdirectory is silently ignored, not an
error — the convention is "top-level files", full stop). Results within one layer are sorted by name.
This produces two parallel bash arrays, `CI_FRAGMENT_LAYERS[]` / `CI_FRAGMENT_PATHS[]`, already in final
emission order (layer order, then file name) — populated once, in the preflight, and read again later by
`wire_gitlab_ci()` when it actually splices; the tag's objects are immutable within one invocation, so
reading them twice (once to validate, once to splice) can never disagree.

**Namespace validation.** `validate_ci_fragment_jobs()` reads each fragment's raw content (`git show
$TAG:$path`) and extracts its top-level YAML mapping keys with the same flat-YAML `grep`/`sed` idiom
`detect_ci_stage()` already uses elsewhere in this script (an unindented, non-comment `key:` at the start
of a line) — no `yq`/`python` anywhere in this script, on this path either. Runnable jobs must start with
`<layer-basename>-` (the layer's own last path component — `java` for `stack/java`, `tooling` for
`tooling`); a violation is a hard stop, with the offending file, job name and expected prefix all named in
the message, before anything is written. Dot-prefixed hidden/template jobs (`.foo:`, which GitLab runs
only via `extends:`, never as standalone jobs) and GitLab's five fixed global keywords (`variables`,
`default`, `workflow`, `include`, `stages`) are **exempt from the namespace requirement** — neither a
hidden job nor a global keyword can ever name a runnable job — but they are **not exempt from the
duplicate check**. Every top-level key — job, hidden job, or global keyword — collected from the
fragments is also checked, across every fragment of every selected layer, for an exact duplicate
(`sort | uniq -d`); two fragments, even in different layers, are never allowed to define the same
top-level key. The reason: the splice is **verbatim concatenation**, never a YAML-mapping merge, so a
second occurrence of the same key does not merge with the first — it silently replaces it once the file
is parsed.

**Collision with the consumer's own jobs.** `preflight_ci_fragment_collisions()` re-runs the same
`ci_strip_managed_block()` + `grep -qE "^${job}:"` check `preflight_tooling()` already applies to the two
fixed job names (`instructions-drift`, `sync-instructions`), but for every fragment job name instead. It
is a **separate function**, not a merge into `preflight_tooling()` itself, because it needs `$TAG` and
`$LAYER_ARR` resolved — and therefore has to run after the tag and per-layer existence checks — while
`preflight_tooling()`'s own marker-consistency check has no such dependency and stays where it always was.

**Splicing.** `wire_gitlab_ci()` emits the two fixed jobs first (unchanged), then, for each entry of
`CI_FRAGMENT_LAYERS[]`/`CI_FRAGMENT_PATHS[]` in order, a one-line identifying comment followed by the
fragment's own content, normalized through `printf '%s\n' "$(git show ...)"` so a fragment missing its own
trailing newline can never run its last line into the next section's separator — the only normalization
applied; the job definitions themselves are never reformatted or re-indented. Because the whole block is
regenerated from scratch on every run (same as the two fixed jobs always were), a layer dropped from
`--layers` simply stops contributing a section — no separate removal logic is needed inside
`.gitlab-ci.yml`, mirroring how its vendored `ci/*.yml` files are pruned by the ordinary stale-file
removal described above rather than by anything fragment-specific.

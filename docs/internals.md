# Maintainer internals

Detail that nobody needs to install or operate a consumer of agent-core — [`README.md`](../README.md)
and its reference companion [`reference.md`](reference.md) cover everything that does. This file is for
someone reading or changing `bootstrap.sh` itself; it is linked from the `reference.md` section its
content used to be part of, rather than duplicated there.

## Vendoring mechanics

Cut from `docs/reference.md`, `## bootstrap.sh — flag reference and mechanics`, "What it does,
mechanically."

The **VENDORED header** is written in each file's own comment syntax — an HTML comment for markdown, `#`
for shell, **for YAML** (a layer's own `ci/*.yml` CI job fragment, see "CI job fragments" below — YAML
has no `<!-- -->` syntax, so the default HTML-comment case would land invalid YAML the instant such a file
is vendored) **and for `.conf`** (the `# ` case exists for any `.conf` this script vendors, e.g. an nginx
config — nginx has no `<!-- -->` syntax either, and stamping one does not merely fail to parse as some
other format: the daemon refuses to start outright on the resulting "unknown directive" the moment the
file is actually used; the case was added for `reports-host/nginx.conf`, Task #137, and stays generic and
correct now that that file is gone, Task #140 — see the "worked example" paragraph below for why the case
list works this way in general), `//` for
JavaScript — and placed after a shebang line or a markdown frontmatter block when there is one, so a
vendored script stays executable and a vendored `SKILL.md` keeps its frontmatter first. One carve-out: a
`.txt` hook payload (e.g. `tooling/hooks/architect-default.txt`) gets no header at all, because that file
is read verbatim into a live session's stdout (a SessionStart hook) and there is no plain-text comment
syntax that would stay invisible there — it is still hashed as-is into the manifest and stays covered by
the drift guard, so nothing is lost; the header was informational only.

`header_for()`'s case list is therefore not "every extension not named falls back safely to HTML
comments" — the default case is only correct for formats that genuinely understand `<!-- -->` (markdown
being the common one). Adding a new vendored file of some other format means checking, before relying on
the default, whether that format's own comment syntax needs its own case here first — `.conf` is the
worked example: it silently produced an invalid file (confirmed empirically, not merely by reading the
`case` statement) until its own `# ` case was added.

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

## Running this repository's own CI locally (Task #296)

This section is about THIS repository's own `verify`-stage jobs, on THIS repository's own private
GitLab instance and its own runner — not about anything a consumer receives via `bootstrap.sh`. It is
maintainer-internal for exactly the reason the rest of this file is: no consumer's `.gitlab-ci.yml`
inherits any of it.

Most `verify` jobs in `.gitlab-ci.yml` (everything outside the `>>> agent-core managed block <<<`
markers, plus `merge-gate-legs-test`) run on `image: agent-core-ci:1`, built from `Dockerfile.ci` at
the repository root, rather than `image: alpine:3.20` plus a per-job `apk add`. That image is **not**
published anywhere — there is no Container Registry involved at all, deliberately (see `Dockerfile.ci`'s
own header for the full reasoning, including why the tag is always a version number and never
`latest`). The runner shares this machine's own Docker daemon, so an image built locally is already
visible to it once its `pull_policy` is `if-not-present` (not GitLab's default, which is `always` —
`always` would ignore the local image and fail looking for it in a registry that does not exist).

**Consequence — a prerequisite, not an implementation detail:** anyone bringing this repository's own
CI up on a machine that does not already have this image built (a fork, a mirror, a CI migration, a
fresh clone of this very repository onto a new machine) needs to, before the `verify` jobs can pass:

1. Build the image once: `docker build -f Dockerfile.ci -t agent-core-ci:1 .`
2. Set the runner's `pull_policy` to `["if-not-present"]` in its own `config.toml` (`[[runners]]` →
   `[runners.docker]` → `pull_policy`) and restart the runner.

Skipping either step fails every `verify` job that references `agent-core-ci:1` with a
Docker-level "image not found" / "pull access denied" error at job start, before any script line
runs — not a mysterious "command not found" three steps into a script, and not something the
pipeline can explain further on its own, since it never reaches this repository's own code. Anyone
hitting it is hitting exactly this gap.

**The other accepted cost, recorded here too, not only in `Dockerfile.ci`:** this image lives only on
the machine it was built on. A `verify` job that starts needing a tool the image does not carry means
`Dockerfile.ci` is edited, the image is rebuilt BY HAND as the next version number
(`agent-core-ci:2`, never re-using `:1`), and every `.gitlab-ci.yml` reference to the old tag is bumped
in the same commit — this runner is unprivileged by design (no docker-in-docker, no privileged mode),
so CI can never do this rebuild for itself.

## Project-owned CI hooks (`.<job>-project`)

Cut from `docs/reference.md`'s "The layer seam" and "Wiring" sections, the implementation detail behind
Task #120.

**Discovery.** `discover_ci_fragment_hooks()` runs right after `discover_ci_fragments()`, over the same
`CI_FRAGMENT_PATHS[]` it just populated, and reads each fragment's raw content again (`git show
$TAG:$path` — a second read of the same immutable tag object, same idiom `validate_ci_fragment_jobs()`
already uses for the same reason: reading twice from an immutable tag can never disagree). For each
fragment it extracts every `extends:` **value**, in any of the three shapes GitLab's own `extends:`
keyword accepts — an inline scalar (`extends: .foo`), an inline bracketed list
(`extends: [.foo, .bar]`), or a block list (`extends:` alone, followed by indented `- .foo` items) — with
the same flat-YAML `awk` idiom `detect_ci_stage()` already uses for `stages:` (no `yq`/`python`
anywhere on this path either). Every extracted value matching the shape `.*-project` (a leading dot, a
`-project` suffix — nothing else about it, no layer or job name, is ever pattern-matched) is recorded into
`CI_PROJECT_HOOKS[]`, deduplicated, in first-seen order (layer order, then file name — the same order
`CI_FRAGMENT_PATHS[]` was populated in). An `extends:` value of any other shape (e.g. a fragment
extending a hidden job it defines within itself) is silently ignored — not every `extends:` target is a
project-owned hook, only the ones matching this one pinned suffix convention are.

**Seeding.** `seed_ci_project_hooks()` is called from inside `wire_gitlab_ci()`, given `$remainder` (the
consumer's own `.gitlab-ci.yml` content, i.e. minus the agent-core managed block, already computed by
`ci_strip_managed_block()`). For each hook in `CI_PROJECT_HOOKS[]` it checks `$remainder` alone —
deliberately never resolving an `include:` chain (decided in session, Task #120) — for an existing
top-level key of that exact name (`grep -qE "^${hook}:"`, the same pattern-based presence test
`preflight_ci_fragment_collisions()` already uses for fragment job names, tolerant of a trailing CRLF the
same way). Absent, it appends (never rewrites — this file already exists on disk by the time
`wire_gitlab_ci()` runs) a three-line stub: a `# project-owned - edit freely; agent-core never regenerates
this` comment, `<hook>:`, then an indented `  variables: {}`. Present — whether hand-filled or seeded by
an earlier run — nothing is written; the existing line(s) survive byte-for-byte. This is the same "seed
only when absent, never overwrite" contract Step 5 (further down this script) already applies to
`project_params.md` and its siblings, just operating on a fragment inside a file `wire_gitlab_ci()` also
rewrites wholesale elsewhere in the same call, rather than on a whole file.

**Why `variables: {}` and not a bare `{}` — a live finding, not a stylistic choice.** The obvious minimal
stub, `<hook>: {}`, is what the Task itself illustrated, and it parses as valid YAML — but it is REJECTED
by this GitLab CE's own CI Lint API (`POST /projects/:id/ci/lint`) with `jobs:<hook> config can't be
blank`, even though the hook is a dot-prefixed hidden job GitLab never runs as a standalone job. This was
found live, on the same disposable scratch branch the Task's proof of work required
(`scratch/120-ci-hook-probe`), not reasoned from the GitLab docs: linting `.probe-project: {}` (extended
by a real job) failed with that error, while `.probe-project:` / `  variables: {}` passed, and the
`merged_yaml` the Lint API returned for a job extending it was identical — modulo the harmless added empty
`variables: {}` — to the same job with no `extends:` at all. `variables: {}` is therefore the seed value:
the minimal one that both lints clean and merges as a genuine no-op.

**Ordering inside `wire_gitlab_ci()` — load-bearing, not incidental.** Two passes read the consumer's own
content, and they must NOT read the same copy of it:

1. Stage detection (`emit_stages`/`detect_ci_stage()`) reads a copy of `$remainder` run through
   `ci_content_without_project_hooks()` — never `$remainder` itself — computed **before**
   `seed_ci_project_hooks()` ever touches `$remainder`. That helper strips out every top-level block whose
   key is one of `CI_PROJECT_HOOKS[]` (the key line plus every more-indented line beneath it), so a project
   hook — whether freshly seeded, seeded on an earlier run, or hand-filled by the consumer — never counts as
   "the consumer has real content of their own" for this decision. Without it, the run right after the one
   that first seeds a hook would see that hook already sitting in `$remainder` (it is on disk now) and the
   broad "any non-comment, non-blank line at all" check `emit_stages` is based on would flip from "nothing
   of the consumer's own yet" (`stage: verify`) to "the consumer has content, but no explicit `stages:`"
   (`detect_ci_stage()`'s fallback, `stage: test`) — a self-inflicted, non-idempotent side effect of seeding
   itself, not a genuine change in what the consumer wrote. This was caught live, by the Task's own
   two-run idempotence check, before it ever reached a real consumer.
2. `seed_ci_project_hooks()` runs next, appending any still-missing hook straight into `$remainder`
   (unfiltered) — the file this function's own presence check and the final splice both read.
3. `has_content` (whether the consumer's own content is printed at all ahead of the managed block, and
   whether a blank-line separator follows it) is computed **after** step 2, from the unfiltered
   `$remainder` — so a consumer that had genuinely nothing yet still sees its freshly seeded hook printed
   as ordinary consumer content, exactly like any other.

Swapping any of these three relative to each other reopens either the non-idempotence above or the
"nothing printed" case; both are exercised by the Task's own proof of work (seed once, re-run twice
byte-identical, hand-edit survives a third run, all three checked against a real GitLab CE instance).

**Collision check: a hook a fragment also defines itself.** A project-owned hook name
(`CI_PROJECT_HOOKS[]`) is a value some fragment's `extends:` line **references** — but nothing stops a
fragment (the same one, or a different one entirely) from ALSO **defining** that exact name as its own
top-level key, which lands the ordinary way in `CI_FRAGMENT_JOBS_ALL[]` via `validate_ci_fragment_jobs()`.
Left unchecked, that combination still produces a real duplicate top-level key once wired — the same
failure mode `preflight_ci_fragment_collisions()` exists to refuse on, just via two different code paths
instead of one: the stub `seed_ci_project_hooks()` writes OUTSIDE the managed block, and the fragment's
own definition of that same key, spliced verbatim INSIDE it. `preflight_ci_fragment_hook_collisions()` —
run right after `validate_ci_fragment_jobs()`, once both `CI_PROJECT_HOOKS[]` and
`CI_FRAGMENT_JOBS_ALL[]` are populated, and before `preflight_ci_fragment_collisions()` — hard-stops on
exactly this, same refuse-rather-than-guess posture, for a fragment-vs-fragment clash this function
cannot see (it only ever reads the consumer's own `.gitlab-ci.yml`, never a fragment's content). The
only presence check that applies to a hook name against the *consumer's* file is the "already seeded?"
one inside `seed_ci_project_hooks()` itself, described above.

## `report-schema-normalize.baseline.json` — committed, and at the root, on purpose (Task #581)

This repository's own root carries a committed data file, `report-schema-normalize.baseline.json`, that
looks at first glance like exactly the kind of run-output leftover Task #581 removed two of
(`report-gap-inventory.json`/`report-gap-inventory-group.json`, see the root `.gitignore`'s own comment
next to their entry). It is not: the two facts below used to live only inside
`tooling/report-schema-normalize.cjs`'s own `--baseline` flag documentation, which is not where a
maintainer auditing the repository root looks for a layout rule, so they are recorded here instead —
nothing about the script or its default changed by writing this section down.

**Why it is committed at all.** `tooling/report-schema-normalize.cjs --check` mines every finalized
`kekrop-task-report/1` report on this project for schema drift it did not introduce and has already
accepted as legacy. Without a durable record of what was already accepted, every `--check` run would
re-report the identical, already-known drift as if it were new, forever — the baseline is that memory:
a plain JSON file mapping each Task to the drift signature already forgiven for it, loaded by `--check`
(filtered out unless `--full` is given) and produced only by an explicit, reviewable `--dump-baseline`
run, never invented or silently grown by any other code path in the script (see the script's own "THE
BASELINE" section for the mechanism). A baseline that lived only in memory, or that regenerated itself on
every run, would silently re-certify whatever the tree happened to look like that day instead of
recording what a maintainer actually reviewed and accepted — committing the file is what makes "already
accepted" a durable, git-blamable fact rather than a re-derived guess.

**Why it lives at the repository root, specifically, rather than beside the script.** `--baseline`'s own
default resolves the path relative to the current working directory, root-relative, the identical
convention `--log` already uses — **deliberately not** `__dirname`-relative (next to
`report-schema-normalize.cjs` itself), the way the schema file it validates against is resolved.
`tooling/` is a **vendored** layer: every file in it ships byte-for-byte into every consumer's own
checkout at the next `bootstrap.sh` re-run (this repository's own `.claude/tooling/` included). A
baseline is not portable tooling — it is one project's own accepted-legacy DATA, specific to the reports
that project's own tracker actually holds. A default that put it beside the script would ship this
project's own baseline into every consumer's checkout the next time they vendor `tooling`, and would
just as wrongly overwrite a consumer's own baseline with agent-core's the next time agent-core re-vendors
itself. The repository root has no such problem: it is the one location that exists, unambiguously, in
every consumer's checkout and in agent-core's own — never vendored, never pruned by a re-vendor, and
already host to the same kind of project-owned, per-consumer data (`.claude/project_params.md`, this
very file's own root-level `Dockerfile.ci`). Moving the file anywhere under `tooling/` was considered and
rejected for exactly this reason (Task #581) — the root is not an oversight to correct, it is the only
placement that survives the vendoring boundary at all.

# Agent Layers Shipped Inside Maven Artifacts — Consumer-Side Sync

A Java/Maven library can ship its own agent rules — conventions specific to that library or
framework, not portable enough to belong in agent-core's own `core/`/`stack/java` — as a separate
Maven artifact published alongside its jar: same `groupId:artifactId:version` as the library
itself, classifier `agent-layer`, type `zip`, zip root shaped exactly like a `stack/<name>/index.md`
role table. This document is the consumer-side half; the packaging side — how a library builds
and publishes such a zip, using vendored agent-core files referenced by path and no agent-core
Maven artifact at all — is `agent-layer.md` (singular; this file's own name is deliberately its
plural sibling). What a
consumer of such a library needs, covered here: how to declare which artifacts to pick up, how the
pickup actually happens, and the one rule every Coder working on this repository must follow when
it bumps one of those dependencies.

## 1. Declaring which artifacts to pick up

Add a `# agent-layers:` line to this project's own `.claude/instructions.yml` (the vendoring
manifest bootstrap.sh already maintains) — a comma-separated list of `groupId:artifactId` pairs,
**no version**:

```
# agent-layers: com.example:my-library,com.example:another-library
```

This is a plain text edit, made by hand (or by whatever change already adds/bumps the
dependency in `pom.xml`) — never something `bootstrap.sh` computes. `.claude/instructions.yml`
is the one vendored-looking file that is never hashed or fenced against a hand edit (it is the
manifest itself; see its own generated header), so editing this one line is always safe.
**`bootstrap.sh` preserves this line, verbatim, across every re-vendor** — a re-sync onto a new
agent-core tag never drops or resets it; it is consumer-owned data living inside a file
`bootstrap.sh` otherwise regenerates wholesale.

Absent, or present but empty: this whole feature is off. Nothing else in this document applies,
and the CI drift check (#ci-drift-check below) is a fast, no-op green.

<!-- id: sync-script -->
## 2. The sync script

`stack/java/tooling/agent-layers-sync.sh` (vendored to
`.claude/stack/java/tooling/agent-layers-sync.sh`) does the actual work, for every artifact named
on the `# agent-layers:` line. Needs `mvn` and `jar` on `PATH` (this stack's own JDK
prerequisite, `README.md`), plus `java` at **JDK 11+** — the same floor `AgentLayerCheck.java`
(`agent-layer.md`) itself requires for its JEP 330 single-file source-launch, since this script
runs that exact file (point 5 below).

1. Resolves the version **this build actually resolves** for that `groupId:artifactId` —
   dependency management, BOMs, parent and properties all included (`mvn dependency:list`
   against the consumer's own `pom.xml`, never a text grep of it). **Reactor-aware, and
   independent of console formatting and of a module's own build-directory configuration:** in a
   multi-module build the artifact may be declared in any one module, not necessarily the
   aggregator root or the last-built module — every module's own resolution is read back from its
   own output file, written to a scratch directory **this script creates and controls itself**
   (never a location a module's own `<build><directory>` could redirect, and never scraped from
   console text), collected after the reactor build finishes and cleaned up unconditionally when
   the script exits. A consumer's own `-q`/`.mvn/maven.config`, forced ANSI colour, locale, Maven
   version, or a module's own absolute/external build-directory override never changes the
   answer. If two modules genuinely resolve *different* versions of the same listed artifact,
   that is a hard, named error citing both versions and both modules, never a silent pick between
   them. A listed artifact that turns out not to be an actual dependency of the build at all (in
   any module) is a hard, named error — never a silent skip — and DISTINCT from the case where
   Maven's own resolution could not be observed at all (a build/tooling problem, e.g. no output
   file was written for any module): that is its own separate hard error, never collapsed into
   "not a dependency".
2. Fetches that version's `agent-layer` zip through this project's own Maven repository access
   (`mvn dependency:copy` — the identical access `java-verify` already uses). A version with no
   such zip published is likewise a hard, named error.
3. Replaces `.claude/stack/<artifactId>/` **wholesale** with that zip's contents — a stale file
   from an older version never survives a version bump.
4. Refuses outright, before touching the network, if `<artifactId>` collides with an
   agent-core `stack/<name>` layer this project already vendors (read from this project's own
   `# layers:` line — e.g. an artifact literally named `java` would collide with `stack/java`
   itself).
5. Validates the resolved layer using `.claude/stack/java/tooling/AgentLayerCheck.java` — the SAME
   single-file program agent-core's own producer-side build runs (`agent-layer.md`), never a
   second, hand-ported reimplementation of its parsing/validation logic: one implementation of the
   check, not two. This gets the consumer BOTH of what that program checks:
   * **Full structural check** — `index.md` present, its role table names at least one file, and
     every file it names is actually present in the zip. A layer that fails this is a named hard
     error, on the same terms as a bad marker below — never silently accepted.
   * **The layer's own optional `agent-core-min-version` compatibility marker** (spelling and
     position rule: `agent-layer.md#compatibility-marker`) — its shape, duplication and
     position are checked by `AgentLayerCheck.java` itself; a marker it cannot trust (declared
     more than once, positioned after the role table's own header row, or not spelled exactly
     right) is a named hard error, reported verbatim.

   Both checks run **before** applying the zip to disk (sync mode) or judging it in-sync
   (`--check` mode), in both modes alike. The sync script itself then compares the marker's own
   value (once known well-formed) against this project's own agent-core pin —
   `.claude/instructions.yml`'s `# tag:` line — since that comparison is this consumer's own
   knowledge, the one thing `AgentLayerCheck.java` cannot supply on its own. No marker at all:
   nothing further to check on that front. A marker whose required minimum this project's tag
   does not meet is likewise a named hard error.

Run it directly for a manual sync:

```
bash .claude/stack/java/tooling/agent-layers-sync.sh
```

Or check whether everything is already in sync, without changing anything on disk:

```
bash .claude/stack/java/tooling/agent-layers-sync.sh --check
```

**The result is meant to be committed to git**, exactly like any other vendored content —
`agent-layers-sync.sh` only ever writes the working tree, it never runs `git add`/`git commit`
itself. Once roles read `.claude/stack/*/index.md` for their own auto-read layer content (every
role's `SKILL.md` already does this, stack-agnostically), a synced-in `.claude/stack/<artifactId>/`
is picked up with no further wiring: it is just another `stack/<name>` directory as far as a
role's own auto-read rule is concerned.

<!-- id: ci-drift-check -->
## 3. The CI drift check

`stack/java/ci/agent-layers-sync.yml` ships the `java-agent-layers-check` job (spliced into this
project's managed CI block like any other `stack/java/ci/*.yml` fragment): it runs the sync
script in `--check` mode on every pipeline, and goes red the moment a committed
`.claude/stack/<artifactId>/` tree stops matching what its declared artifact's currently-resolved
version actually publishes — the mechanical enforcement of the Coder rule in #coder-rule below — **or** the
moment a listed artifact fails `AgentLayerCheck.java`'s own structural/marker validation (#sync-script
point 5 above), including a marker that requires a higher agent-core pin than this project's own
`.claude/instructions.yml` `# tag:` line currently carries. It is a fast no-op, green, whenever
`# agent-layers:` is absent or empty.

<!-- id: coder-rule -->
## 4. Coder rule — bump the dependency, run the sync, same commit

**Bumping the version of a listed `agent-layers:` artifact — directly, or indirectly through a
BOM/parent move that changes what this build resolves for it — is accompanied, in the SAME
commit, by running `agent-layers-sync.sh` and committing whatever it changes under
`.claude/stack/<artifactId>/`.** This is the one rule this file exists to state for the Coder
role specifically (`stack/java/index.md` routes this file to `coder`, always): a version bump
without the matching sync is exactly what `java-agent-layers-check` (#ci-drift-check) is built to catch, but
catching it after the fact in CI is strictly worse than never letting a mismatched commit exist
in the first place — the review round it costs is the whole reason this rule is written down
rather than left to the CI job alone.

## 5. Coexistence with agent-core's own vendoring machinery

Verified by this stack layer's own test suite, never merely assumed:

* **`bootstrap.sh`/`tooling/sync-instructions.sh` never prune or rewrite
  `.claude/stack/<artifactId>/`.** `bootstrap.sh`'s own stale-file sweep only ever removes a path
  that a PREVIOUS run's own manifest listed; a file this sync script writes is never listed
  there (it is not part of any agent-core layer), so it is never a candidate, by construction.
* **`tooling/instructions-drift.sh` neither hashes these files nor flags them as unknown.**
  Its file-list check excludes any `.claude/stack/<name>/` subtree whose `<name>` is NOT itself a
  `stack/<name>` prefix this project's own manifest already lists — derived dynamically from the
  manifest at guard-run time, never a hardcoded artifact-id list.
* **The vendored-file write fence never blocks the sync script's own writes** — it denies a hand
  `Write`/`Edit` of a path `.claude/instructions.yml` LISTS as vendored; a path this sync script
  writes is never listed there either, for the identical reason as the two bullets above.

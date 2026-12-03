### VEN-STK-1 — `stack/docs/tooling/docs-facts.cjs` is the checker CLI of the docs layer, with one exit-code contract for all its commands
- **kind:** req

Run from the repository root (or with `--root <dir>`); Node core only. Commands: `check` (the CI job `docs-facts-check` and a pre-commit step: parser, limits, lock, staleness, orphans, coverage), `impact` (what the working tree made stale), `accept <ID...>` and `init` (the only writers of `docs/facts.lock`), `scopes`, `pack <scope> [--part N]`, `toc [<area>]`, `find <words...>`, `show <ID> [--deps N]`, `translate-plan <lang>` and `translate-apply <lang> <file>`. Configuration is `.claude/docs-facts.json`.
Exit 0 success; 1 the command found failures (a named file and line, a stale, orphaned or uncovered fact, a limit exceeded) or refused; 2 usage error. The contract of record is `stack/docs/docs-facts.md`; where script and contract differ, the contract wins.

### VEN-STK-2 — `stack/docs/tooling/hooks/docs-facts-impact.cjs` hands a docs edit's stale facts back to the agent after the edit
- **kind:** req

A `PostToolUse` hook on `Edit`, `Write` and `MultiEdit`, wired by bootstrap when the docs layer is selected. Input is the hook's stdin JSON. When the edited file is a `*.md` under a configured `docsPaths` directory (not the lock) or a repo file recorded as an asset in the lock, and the project has `.claude/docs-facts.json`, it runs `docs-facts.cjs impact` from the project root found by walking up from the edited file (the worktree, not the hook's own checkout) and returns a non-empty parcel as `additionalContext`, capped at 20000 characters.
It is silent on an unparsable payload, another tool, an unrelated file, no config or an empty parcel. A failing or timed-out `impact` (20 s) is reported in the delivered context. It always exits 0 and never denies.
### VEN-STK-3 — `stack/java/tooling/agent-layers-sync.sh` syncs third-party agent-layer zips into `.claude/stack/<artifactId>/`
- **kind:** req

Consumer-side, run by hand or, with `--check`, by the CI job of `stack/java/ci/agent-layers-sync.yml`. Input: the `# agent-layers:` line of `.claude/instructions.yml` (`groupId:artifactId` pairs, no version); absent or empty means off, exit 0. It resolves each version through Maven for this build, downloads the `agent-layer` zip, runs `AgentLayerCheck.java` on it, compares the layer's `agent-core-min-version` marker with the manifest's `# tag:` pin, and replaces the directory wholesale; it never runs `git add` or `commit`. Options `--check`, `--manifest`, `--pom`, `--target-root`, `--settings`, `--agent-layer-check`, `-h`.
`--check` writes nothing and exits non-zero naming every differing artifact and file. Failures, each named: an artifactId equal to a vendored `stack/<name>` layer (refused before any network call), a failed layer validation, an unmet or unparsable-pin marker minimum.

### VEN-STK-4 — `stack/java/tooling/AgentLayerCheck.java` validates one agent-layer directory and reports its compatibility marker
- **kind:** req

Single-file Java 11+ program (`java AgentLayerCheck.java <layer-dir> [--marker-only]`), run by a producer library's build and by `agent-layers-sync.sh`. Full mode requires the directory, its `index.md`, a role table naming at least one file, every named file present, and an optional marker `<!-- agent-core-min-version: vX.Y.Z -->` that is unique and before the role table; success is one `OK:` line on stdout, exit 0.
`--marker-only` skips the completeness checks and prints `MARKER_ABSENT` or `MARKER_VERSION=<X.Y.Z>` (no leading `v`), exit 0. Any failure, including a malformed, duplicate or misplaced marker, is exactly one `ERROR:` line on stderr and exit 1; a usage error prints `Usage:` to stderr and exits 1.

### VEN-STK-5 — A re-vendor keeps the consumer's `# agent-layers:` manifest line and leaves a synced agent-layer directory alone
- **kind:** req

The `# agent-layers:` line of `.claude/instructions.yml` is consumer-owned data: `bootstrap.sh` carries it forward verbatim on every re-vendor, writes none for a consumer that never declared one, and a first vendor of `stack/java` adds none.
A `.claude/stack/<artifactId>/` directory that `agent-layers-sync.sh` populated for a foreign artifact is neither pruned nor rewritten by that re-vendor, and `bootstrap.sh` does not report it as stale. The layer's own `stack/java` tooling stays vendored.
Checked with two real `bootstrap.sh --tag HEAD` runs over one scratch git repository, the manifest line and a foreign layer directory added between them.

### VEN-STK-6 — `java-agent-layers-check` extends the same two hooks in the same order as `java-verify` and shadows nothing they supply
- **kind:** req
- **depends:** VEN-STK-19

In `stack/java/ci/agent-layers-sync.yml` the job has `extends: [.java-verify-defaults, .java-verify-project]`, identical to `java-verify` in `stack/java/ci/java-verify.yml`, so the one documented place to pin `JAVA_VERIFY_IMAGE`, the project hook, reaches both jobs.
The job declares no `image:` and no `variables.JAVA_VERIFY_IMAGE` of its own, and `.java-verify-defaults` carries no `script`, `before_script`, `rules` or `artifacts` key that could leak into the job through `extends`. The `rules:` of both jobs are their own, as VEN-STK-19 says.
Checked structurally on the real fragment text; GitLab's own merge algorithm is not re-implemented.

### VEN-STK-7 — `docs-facts.cjs check` fails a fact whose body names another existing fact that its `depends` omits
- **kind:** req
- **depends:** VEN-STK-1

Every ID-grammar token in a fact's body that names an existing fact other than the fact itself must appear in that fact's `depends`; mentions count wherever they stand in the body, code spans included.
A token is a maximal run of `[A-Za-z0-9-]`: `I-M-1.` and `(I-M-1)` contain the token `I-M-1`, while `I-M-1-based`, `XI-M-1` and `I-M-1-` do not; such a glued reference is left to the Tech-Writer's semantic-link duty, not to `check`.
A missing entry is a `check` failure (exit 1) naming the file and line, the mentioning fact and the missing ID. Adding the ID to `depends` clears it.

### VEN-STK-8 — `docs-facts.cjs check` ignores an ID-shaped body token that names no fact, and a fact's mention of itself
- **kind:** req
- **depends:** VEN-STK-1

A token that matches the ID grammar but names no fact (for example `SHA-256`, `UTF-8`, or the ID of a removed fact) is never a missing dependency. A fact naming its own ID in its body is likewise not required to list itself.
Neither case changes the exit code of `check`.

### VEN-STK-9 — `docs-facts.cjs` allows cycles in `depends`
- **kind:** req
- **depends:** VEN-STK-1

Facts may depend on each other in a ring of any length; `check` reports no cycle error, and `impact`, `accept` and `show --deps` terminate on one, listing each fact once.
Staleness stays one hop: a changed fact makes stale only itself and the facts that directly list it in `depends`, never the whole ring.

### VEN-STK-10 — `docs-facts.cjs check` still fails a fact that lists itself in `depends`
- **kind:** req
- **depends:** VEN-STK-1

A `depends` entry equal to the fact's own ID is a `check` failure (exit 1) naming the file, line and fact, even though cycles through other facts are allowed.

### VEN-STK-11 — `docs-facts.cjs` lock commands keep running while a mention entry is missing from `depends`
- **kind:** req
- **depends:** VEN-STK-1, VEN-STK-7

While a body mention is missing from `depends`, `init`, `impact` and `accept` still run and exit 0; only `check` reports the missing entry, so entries can be added and accepted one fact at a time.
They refuse (exit 1) on a parser violation, a `depends` entry naming no fact, a duplicate ID or an asset that cannot be hashed.

### VEN-STK-12 — `docs-facts.cjs check` fails a fact whose title or body holds a tracker reference or a date outside a code span
- **kind:** req
- **depends:** VEN-STK-1

Two rules, each a `check` failure (exit 1) naming the file, line, fact ID, the rule name and the matched token; the metadata items are not scanned.
`fact-content-tracker-ref`: the token `#` or `!` followed by digits, not preceded by a letter, a digit or `&` (so `C#1` and an HTML numeric entity are not hits), or a URL containing `/-/issues/` or `/-/merge_requests/`.
`fact-content-date`: a whole-token date of four digits, a dash, two digits, a dash and two digits (`YYYY-MM-DD`).
An inline code span (matching backtick runs on one line) and a fenced code block in the body are exempt from both rules, so a fact may quote the system's own input.

### VEN-STK-13 — `docs-facts.cjs check` fails a fact that names a test-shaped file, code spans included
- **kind:** req
- **depends:** VEN-STK-1, VEN-STK-15

The rule is `fact-content-test-name`; it applies to the title and body (never the metadata items), has no code-span exemption, and each hit is a `check` failure (exit 1) naming the file, line, fact ID, the rule name and the matched token.
Its files are the ones the coverage scan reads under `testPaths`; a token is a maximal run of `[A-Za-z0-9_.-]` with its trailing dots removed (sentence punctuation, so a name ending a sentence is still a hit), matched case-sensitively as a whole token.
A file whose stem is test-shaped (VEN-STK-15) contributes two hits: its full basename (extension included) and its stem.
A file whose stem is not test-shaped contributes nothing, neither its full basename nor its stem, so public file names and ordinary words equal to a fixture's name stay legal.
With no `testPaths` configured the rule checks nothing.

### VEN-STK-14 — The fact-content failures of `docs-facts.cjs check` have no ignore list, config switch or soft mode
- **kind:** req
- **depends:** VEN-STK-1, VEN-STK-12, VEN-STK-13

The tracker-reference, date and test-name rules are not configurable in `.claude/docs-facts.json` and have no per-fact or per-file exemption; the only exemption is the code-span one of the first two rules.
The fix for a hit is editing the fact; `check` lists every hit in one run.

### VEN-STK-15 — A file name is test-shaped for `docs-facts.cjs check` when its stem matches one of four clauses
- **kind:** req
- **depends:** VEN-STK-1

The stem is the basename without its last extension, or the whole basename when it has none; it is test-shaped when it matches at least one clause:
1. `Test` (capital T, lowercase rest) anywhere.
2. `test` or `TEST`, preceded by the start of the stem or a non-letter and not followed by a lowercase letter (hits `test_foo`, `foo_test`, `foo.test`, `testFoo`, `TEST_DATA`; non-hits `latest`, `contest`, `attestation`, `testing`).
3. The case-sensitive suffix `IT`, preceded by a lowercase letter or a digit (hits `CorsIT`, `Http2IT`; non-hits `AUDIT`, `LIMIT`, `IT` alone).
4. The suffix `Spec`, or the suffix `spec` directly preceded by `.`, `_` or `-` (hits `FooSpec`, `foo.spec`, `foo_spec`; non-hit `SpecialPermission`).

### VEN-STK-16 — `docs-facts-impact.cjs` bounds its `impact` child at 20 s, overridable by `DOCS_FACTS_HOOK_TIMEOUT_MS`
- **kind:** info
- **depends:** VEN-STK-2

The bound is overridden by a positive integer in `DOCS_FACTS_HOOK_TIMEOUT_MS` (milliseconds; a test seam). Unset, empty, non-numeric, zero or negative keeps 20000, and a value with trailing text uses its leading integer.
The hook reads it from its own process environment, set by whoever launches the session, never from the edited file or any command string. On a timeout the child is killed and the delivered report names the bound in seconds.

### VEN-STK-17 — `docs-facts-impact.cjs` warns, after an edit, when the worktree's uncommitted changes mix fact files with other files
- **kind:** req
- **depends:** VEN-STK-2, VEN-STK-18

After an `Edit`, `Write` or `MultiEdit` in a project that has `.claude/docs-facts.json`, the hook inspects the uncommitted changes (staged or not) of the edited file's worktree. When they hold at least one governed fact file and at least one other path (VEN-STK-18), it returns one hint in the same `additionalContext` channel as VEN-STK-2. The hint names both sets as bounded lists and says to commit the fact files alone first, because the doc-first facts-first check refuses the merge otherwise.
It is silent while a merge is in progress (`MERGE_HEAD` present), outside a git worktree, and when the set is not mixed (facts and lock only, or no fact file). It never blocks and never fails the edit: the hook still exits 0.

### VEN-STK-19 — `java-verify` and `java-agent-layers-check` run on a merge request pipeline only when the merge request changes one of their inputs
- **kind:** req
- **depends:** CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4, CI-FP-6, UI-WEB-142

Each of the two jobs has its own `rules:` in its fragment, `stack/java/ci/java-verify.yml` and `stack/java/ci/agent-layers-sync.yml`: the exclusion rule of UI-WEB-142 first, the input filter of CI-FP-1 on a merge-request-event pipeline, and none on any other pipeline (CI-FP-3), a default-branch push, a release branch and a tag included. The list of `java-verify` is its fragment, `.claude/stack/java/`, `.gitlab-ci.yml`, every `pom.xml`, the Maven wrapper and `.mvn/`, every `settings*.xml` and the source files of the kinds java kt kts groovy scala xml properties (CI-FP-2); that of `java-agent-layers-check` is its fragment's machinery, every file under `.claude/stack/`, `.claude/instructions.yml`, `.gitlab-ci.yml`, every `pom.xml`, the Maven wrapper and `.mvn/`, and every `settings*.xml`. Neither is a barrier job (CI-FP-6).

### VEN-STK-20 — The only override of the merge request filter of the two Java jobs is the variable `JAVA_VERIFY_SOURCE_INPUT`
- **kind:** req
- **depends:** CI-FP-4, VEN-STK-19

A `rules:` set in the hook `.java-verify-project` changes neither filter of VEN-STK-19, because a job's own `rules:` wins over an extended hook. The one override is the variable `JAVA_VERIFY_SOURCE_INPUT` (default `**/src/**/*`, in `.java-verify-defaults`), set in that hook, which adds layout-dependent source paths to the list of `java-verify` only; `java-agent-layers-check` has no overridable variable.

### VEN-STK-21 — `java-verify` uses one Maven repository cache key per project, independent of the ref
- **kind:** req
- **depends:** VEN-STK-19

The cache of the Maven repository at `.m2/repository` has a single key for the whole project: it does not contain the branch, tag or merge request, so every pipeline of the project names the same cache and a new branch no longer starts cold. The `.m2/repository` path contract and `MAVEN_OPTS` are unchanged.

### VEN-STK-22 — Only the default branch writes the shared `java-verify` cache; every other pipeline only restores it
- **kind:** req
- **depends:** VEN-STK-21

The cache policy of `java-verify` is `pull-push` on a pipeline of the default branch and `pull` on every other pipeline: a branch, a merge request and a tag pipeline restore the shared cache of VEN-STK-21 and never upload it.
The choice is made on the ref the pipeline actually runs for, so it holds in a merge request pipeline too, where the branch variable of the commit is unset.

### VEN-STK-23 — A consumer overrides the cache key and policy of `java-verify` through the hook `.java-verify-project`
- **kind:** req
- **depends:** VEN-STK-21, VEN-STK-22

The key of VEN-STK-21 and the policy of VEN-STK-22 can be replaced by a consumer in the hook `.java-verify-project`. The `.m2/repository` path contract and `MAVEN_OPTS` stay as the layer defines them.
A consumer replaces the policy by setting `cache: policy:` literally in the hook; it then applies to every pipeline, the default branch included. Setting the variable `JAVA_VERIFY_CACHE_POLICY` (default `pull`) in the hook or as a project variable does not change the default-branch policy: the job's `rules:variables`, which sets that variable to `pull-push` on the default branch, takes precedence over a job variable, so that pipeline stays `pull-push`. This differs from `JAVA_VERIFY_SOURCE_INPUT`, which a hook variable does override.

### VEN-STK-24 — The layer recommends a consumer to turn OFF the GitLab setting "Use separate caches for protected branches"
- **kind:** info
- **depends:** VEN-STK-21, VEN-STK-22

With the setting on, the default branch (protected) writes the `-protected` archive of the shared key, while an unprotected branch reads the `-non_protected` archive that nobody writes, so branches stay cold and the scheme of VEN-STK-22 does nothing.
The cache-poisoning path that the setting closes is accepted: development is fully controlled and no deliberate attacker is expected, `java-verify` runs `mvn verify` and publishes nothing, and a consumer's publish job must not restore this cache (part of the recommendation). agent-core never changes a consumer's project settings; this is advice, not a check.

### VEN-STK-18 — The "other paths" of the `docs-facts-impact.cjs` mixed-commit hint are the paths MCP-MR-41 counts as code
- **kind:** req
- **depends:** MCP-MR-41

An other path is any changed path that MCP-MR-41 counts as code: a fact file, the lock, a path in the translation tree (`translationPath`, default `docs-translated`), the `copyPath` of a `linkedRepositories` entry and a non-Markdown file under a docs path other than `.` are all excluded from both sets.

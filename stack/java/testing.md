# Java Stack — Testing Constraints & Execution Contract

Stack-specific instance of the testing rules the `qa`, `coder` and `reviewer` roles rely on; those
roles reach this file through this layer's `index.md` (see `README.md` here). Project-specific
execution-oracle detail (e.g. bytecode verification) stays in the consumer's own `project_patterns.md`
— this file carries only the Java/Maven-generic facts.

**This file covers running tests, not only writing them.** The rules below the
"Constraints" heading were the whole of this file before; the sections that follow (layout, the
unit/integration split, the oracle command, what counts as green, CI reproducibility) are what a
consumer vendoring `stack/java` previously had no answer for at all.

## Constraints

* **Framework:** JUnit 5 (Jupiter) EXCLUSIVELY. Do not use JUnit 4 or TestNG. All `@Test` annotations
  must be imported from `org.junit.jupiter.api`.
* **Assertions:** AssertJ (`org.assertj.core.api.Assertions.assertThat`). Fluent assertions are
  REQUIRED for verifying deep object structures, chained builder states, and exception messages.
  Avoid standard JUnit assertions (`assertEquals`, `assertTrue`).
* **Mocking (Strict Limits):** Mockito (`org.mockito`) is permitted ONLY for isolating infrastructure
  boundaries (e.g., File I/O, ClassLoaders, network calls). Mocking pure data structures, domain
  models, or Builders is STRICTLY PROHIBITED. Use real instances for model testing.

<!-- id: format-gate -->
## Formatting: the parent's format gate

* **Before every commit the Coder and QA run `mvn spotless:apply`** and commit what it produced; the
  gate is `mvn verify`, which fails on any file the formatter would change (`build-gates.md#format-gate`).
* **Where the gate is active** (the consumer's `<parent>` is `agent-core-parent` at the version that
  introduced the gate or later, and `spotless.check.skip` is not set), the formatter decides
  formatting, line width (100 columns), wrapping and import order. These are never review findings,
  and a role never hand-edits whitespace to satisfy them.
* **Where it is not active** (another parent, or the skip property set), these stay open to review.

## Where tests live, and the unit/integration split

* Both kinds of test live under the standard Maven test root, `src/test/java` (mirroring the
  production package under `src/main/java`) — there is no separate source root for integration
  tests; the split is by **naming convention**, not by directory:
  * **`*Test.java`** — a unit test, run by `maven-surefire-plugin` in the `test` phase. The default,
    and by far the more common case: fast, no external process, no `<parent>`/`<child>` fixture
    reused across classes.
  * **`*IT.java`** — an integration test, run by `maven-failsafe-plugin` in the `integration-test`
    phase (a module opts failsafe in — see `stack/java/build-gates.md#test-execution-gate-surefire-failsafe`). Use
    this suffix only for a test that genuinely needs something surefire's phase does not provide
    (a packaged artifact, a container, a real network boundary) — a test with no such need belongs
    in `*Test`, since giving it the `*IT` suffix out of habit only makes surefire silently skip it.
* Both suffixes are the **default** naming patterns both plugins already recognize with no
  configuration — do not rename this convention per-project without also reconfiguring
  `<includes>`/`<excludes>` on both plugins, which is a deviation this file does not template.

## The oracle command

* **`mvn -B -e verify`** — never `mvn test`. `test` stops before failsafe's `integration-test` /
  `verify` goals ever run, so a suite gated on `test` alone silently never executes its `*IT` classes
  even where a module opted failsafe in (`stack/java/build-gates.md`). `verify` is the one command
  that always includes the whole surefire + failsafe picture, whether or not a given module actually
  has any `*IT` classes.
* This is the exact command `stack/java/ci/java-verify.yml` runs — the CI oracle and the
  local one are the same invocation, so a green pipeline and a green local run mean the same thing.

## What counts as green

* Zero compiler warnings under `-Xlint:all,-processing` + `-Werror` (`stack/java/build-gates.md`,
  "Compiler gate") — `verify` compiles before it tests, so this gate is measured on every run, not a
  separate step.
* Every `*Test` (surefire) and, where a module opted in, every `*IT` (failsafe) passes. A test that is
  merely skipped (`@Disabled`, an assumption failure) does not fail the build — that is JUnit 5's own
  behavior, not a rule this file adds — but a skip is not silent either: surefire/failsafe both report
  it in the build summary, so a reviewer scanning CI output for "green" still sees it named.
* No coverage threshold is enforced by this layer or by the published parent POM
  (`stack/java/maven-parent.md`) — JaCoCo, where a consumer wires it, is opt-in and advisory here,
  never a build-failing gate this file defines.

## CI reproducibility

`stack/java/ci/java-verify.yml`'s three defaults exist specifically so a local `mvn -B -e verify` and
the CI run behave the same way, modulo the one thing CI needs that a workstation does not (a cold
cache on the very first run):

* **`-B`** (batch mode) — never wait on an interactive prompt Maven might otherwise issue; a CI runner
  has no terminal to answer one, so without this flag a job would hang rather than fail loudly.
* **`--no-transfer-progress`** — suppresses Maven's per-chunk download progress lines, which otherwise
  turn a CI log into mostly noise with no diagnostic value once dependencies are already cached.
* **A `~/.m2`-equivalent dependency cache**, one per project under the fixed key `java-verify`, so a
  new branch restores what the default branch uploaded instead of re-downloading the whole dependency
  tree. Only pipelines of the default branch upload it (`pull-push`); every other pipeline (branch,
  merge request, tag) only restores it (`pull`). The header of `stack/java/ci/java-verify.yml`
  ("Maven repository cache") and the facts VEN-STK-21..24 state the scheme, including the
  recommendation to turn off the GitLab setting "Use separate caches for protected branches". This is a
  job default, not a fixed value — see `stack/java/build-gates.md#ci-job-stack-java-ci`'s section for exactly which
  parts of the job are consumer-overridable CI/CD variables, and the note on how that override
  direction was verified live rather than assumed.

## Coverage: JaCoCo report, no threshold

`stack/java/ci/java-verify.yml`'s `java-verify` job surfaces coverage two ways, and no
more:

* the JaCoCo HTML report — generated by the `jacoco-maven-plugin` execution the published parent POM
  wires (`stack/java/maven-parent.md`), under `target/site/jacoco/` per module — is
  published as a **job artifact**, browsable from the pipeline page;
* an **aggregate instruction-coverage percentage**, parsed from the `jacoco.csv` every reporting module
  produces and surfaced through the job's `coverage:` regex, so GitLab shows the number on both the
  pipeline page and the merge request widget.

**No threshold is enforced, deliberately — this is a report, not a gate.** JaCoCo, like failsafe above,
is opt-in per module: a module that never adds the bare `<plugin>` declaration produces no
`jacoco.csv` at all, and the job reports that plainly rather than failing. An unmeasured percentage is
just a number; turning it into a gate means choosing a minimum percentage AND a set of excluded
packages/classes, and that is a **project decision**, not a fact this stack layer — or the parent POM it
ships — can settle once for every consumer. Where a project wants that gate, it belongs in the
consumer's own `project_params.md#quality-gate-commands`, the same place the compiler gate's exact
command already lives; this layer's job is to make the number visible, not to decide how much of it is
enough.

**In-diff coverage visualization in the merge request (per-line highlighting in the diff view) is out
of scope here, deliberately, not by omission.** It needs converting the JaCoCo report to another
format (e.g. Cobertura) and wiring GitLab's `artifacts: reports: coverage_report` — extra machinery
beyond the two surfaces above. Revisit as its own Task if the HTML report and the MR percentage turn
out not to be enough.

## Nullability on array types (TYPE_USE annotation trap)

`org.jetbrains.annotations.@NotNull` / `@Nullable` are `TYPE_USE`, so in the modifier position they
bind to the **component** type, not to the array: `@NotNull byte[] b` is read as `(@NotNull byte)[] b`
— the annotation lands on the primitive and the array's nullability is never declared at all. The
array itself MUST be annotated in the **array-type position**: `byte @NotNull [] b`,
`String @Nullable [] s`. This is a compile-time contract only (the erased descriptor is unchanged, so
fixing it is never a breaking change), but in the modifier form the declared contract is silently
absent for IDEs and static analysis. The same applies to reference component types
(`@NotNull String[]` annotates the component type, not the array) — there it is legal and merely means
something else, which makes it the easier of the two to miss.

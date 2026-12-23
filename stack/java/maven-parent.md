# Java Stack — Consuming the Published Parent POM

Stack-specific instance of "how a Java-stack consumer takes agent-core's own build configuration as a
resolvable artifact instead of transcribing it". This file is consumer-facing: it documents
`<parent>`, the inherited gates, and the Spring Boot constraint for whoever adopts `stack/java` in a
real Java project. It does not carry the artifact's own definition — that is `pom.xml` at the root of
`kekrop-lab/agent-core/instructions` (this repository), which is this file's source of truth; if the two
ever disagree, `pom.xml` wins and this file is stale.

## What gets published, and where

* Coordinates: `org.kekrop.agent-core:agent-core-parent`, packaging `pom`.
* **Current version of the parent: `1.0.0`.** The parent has its own version, written in its `pom.xml` and raised by
  hand when that file changes. It is not the version of the release tag you vendored `stack/java` at.
* Published to **Maven Central**, signed. Maven resolves it with no `<repository>` entry and no credential.

## Setting `<parent>`

```xml
<parent>
  <groupId>org.kekrop.agent-core</groupId>
  <artifactId>agent-core-parent</artifactId>
  <version>X.Y.Z</version> <!-- the parent's current version, above; never a range -->
  <relativePath/> <!-- resolve from the repository, not a sibling checkout -->
</parent>
```

**Declare your own `licenses`, `developers`, `scm` and `url`.** A project that does not declare them inherits this
parent's, so its poms would claim the MIT license, this parent's developer and this parent's repository.

That inherits, with **no further declaration needed** (both are bound to the default jar-packaging
lifecycle automatically):

* the compiler gate — `maven-compiler-plugin` with `-Xlint:all,-processing` plus `-Werror`
  (`stack/java/build-gates.md`'s template, instanced);
* `maven-surefire-plugin`, pinned to a version with built-in JUnit 5 (Jupiter) provider auto-detection;
* the `flatten-maven-plugin` / `${revision}` version convention (`build-gates.md`) — this one is
  **active and inherited automatically**, not merely managed: every consumer module gets it wired the
  instant it takes this parent, with no bare `<plugin>` declaration required.

Two more are **managed but not bound to any lifecycle phase by default** — a consumer module that wants
them adds a bare declaration (groupId + artifactId, no version, no config) to its own
`<build><plugins>`, which activates the managed executions this parent already wired:

```xml
<build>
  <plugins>
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-failsafe-plugin</artifactId>
    </plugin>
    <plugin>
      <groupId>org.jacoco</groupId>
      <artifactId>jacoco-maven-plugin</artifactId>
    </plugin>
  </plugins>
</build>
```

* `maven-failsafe-plugin` — only a module with `*IT.java` integration tests needs it.
* `jacoco-maven-plugin` — prepares the coverage agent and renders a report; this parent enforces **no
  coverage threshold** (that is a separate concern, not this parent's job to decide for every consumer).

The default Java release level is `17`, via the `maven.compiler.release` property. Override it per
consumer by **redefining that same property** in the consumer's own `<properties>` — never by
re-declaring `maven-compiler-plugin` with a different `release`/`source`/`target` element, which would
silently stop inheriting the rest of that plugin's managed configuration (the `-Werror` gate included).

**This property is one half of a coupling; the other half is the CI build image.** The compiler cannot
enforce a release level higher than the JDK actually running it — `stack/java/ci/java-verify.yml`'s
`JAVA_VERIFY_IMAGE` (a value the consumer MUST set, `stack/java/README.md`'s "Parameterizing
`java-verify`") is the image whose JDK actually compiles this artifact, and it must be at least as new as
whatever `maven.compiler.release` resolves to here. Neither document is the sole source of "which Java
version this project builds on": this file states the compiler-side property, `ci/java-verify.yml` and
`stack/java/README.md` state the image, and keeping the two in agreement is the consumer's own
obligation — no mechanism in this layer checks it.

## The Spring Boot constraint — read this before reaching for `spring-boot-starter-parent`

**Maven allows exactly one `<parent>`.** A consumer that wants both this parent's build-gate
configuration AND Spring Boot's own defaults cannot declare `spring-boot-starter-parent` as `<parent>`
too — that would silently discard everything `agent-core-parent` wires (the compiler gate, `-Werror`
included). The resolution is: **this parent stays `<parent>`, and Spring is pulled in as a BOM import**
in `<dependencyManagement>` instead of `spring-boot-starter-parent`:

```xml
<parent>
  <groupId>org.kekrop.agent-core</groupId>
  <artifactId>agent-core-parent</artifactId>
  <version>X.Y.Z</version> <!-- the parent's current version, above -->
  <relativePath/>
</parent>

<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-dependencies</artifactId>
      <version>3.x.y</version> <!-- pin an actual Spring Boot release -->
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

This gets the Spring Boot BOM's dependency version alignment without taking `spring-boot-starter-parent`
as a second parent (which Maven cannot do at all) or losing this parent's compiler/surefire/failsafe/
JaCoCo/flatten wiring. A consumer that needs `spring-boot-maven-plugin` (the repackage goal, etc.) adds
it directly under its own `<build><plugins>`, pinned to the same Spring Boot version as the BOM import
above — that plugin does not require `spring-boot-starter-parent` either.

## Publishing an agent layer — not this parent's concern any more

A library that wants to ship its own framework-specific agent rules as a separate `agent-layer`
zip artifact next to its jar does **not** need this parent at all: packaging that zip used to be
an opt-in profile carried here, but that coupling forced a library
that wants to ship a layer to also take this parent as its own `<parent>` — the wrong requirement
for a library that is itself published and embedded elsewhere. The producer route is now entirely
self-contained: a vendored assembly descriptor referenced by path, plus a vendored single-file
Java check bound into the build directly, neither of which needs this pom or its `<parent>` chain. See `agent-layer.md` for the full contract.

## OWASP Dependency-Check — managed, inert, opt-in

The parent's `pluginManagement` carries `org.owasp:dependency-check-maven` with the shared gate values:
goal `aggregate`, `failBuildOnCVSS` 7, `skipTestScope`, `suppressionFile`
`dependency-check-suppressions.xml`, and the NVD API key as an environment-variable NAME through
`nvdApiKeyEnvironmentVariable` (default `NVD_API_KEY`, never a value). Nothing runs until a consumer
invokes the goal; the opt-in CI job `java-dependency-check` and `tooling/dependency-check.sh` do that
(`README.md#parameterizing-java-dependency-check`).

* **The plugin version is the property `dependency-check.version`**, with a working default in the
  parent. Bump the plugin by redeclaring that property in the consumer's own `<properties>`; no new
  agent-core tag is needed for it. The default is `12.2.2`, deliberately below the newest 13.x line:
  13.x rejects every NVD call made without an API key (observed on 13.0.0), 12.2.2 works keyless. A
  consumer that has an NVD API key may redeclare the property with a 13.x version.
* A project that does not take this parent gets the same `12.2.2` from `tooling/dependency-check.sh`
  (and so from the CI job), unless it declares `dependency-check.version` itself or sets
  `DEPENDENCY_CHECK_PLUGIN_VERSION`; Maven is never left to pick the newest release.
* The suppressions file **content** and any per-module `dependency-check.skip` live in the consumer's own
  repository and pom, never in the parent.
* A project that does not take this parent can still run the check: the script passes the CVSS 7 gate on
  its own command line.

## Format gate — active, inherited, on by default

Unlike Dependency-Check, the format gate is **not inert**: the parent's `<build><plugins>` carries the
Spotless Maven plugin with google-java-format (style `AOSP`, 100 columns, `formatJavadoc` and
`reflowLongStrings` off), and its `check` goal is bound to `verify`. A consumer that takes this parent
at the version that introduced the gate has it with no declaration of its own: `mvn verify` fails on an
unformatted file, naming it, and `mvn spotless:apply` fixes it (`build-gates.md#format-gate`).

* **Properties** (redeclare in the consumer's own `<properties>`; no new agent-core tag is needed):
  `spotless.version` (default `3.12.0`), `google-java-format.version` (default `1.28.0` below Java 21,
  `2.0.0` on Java 21 or newer, because 2.x cannot run on an older build JVM) and `spotless.check.skip`
  (default `false`).
* **`spotless.check.skip` is an escape hatch, not the adoption path.** Set to `true` it skips only the
  `check` goal. To adopt the gate, bump the parent, run `mvn spotless:apply` once over the whole tree
  when no task branch is open, commit the result alone and list that commit in `.git-blame-ignore-revs`.
* A consumer whose build runs on a JDK older than 21 gets formatter `1.28.0`, whose output can differ
  from `2.0.0`; keep one build JVM per project so a local run and CI format alike.

## What this parent deliberately does NOT decide

* No dependency versions beyond the plugin coordinates above — no logging framework, no test-library
  BOM, nothing domain-specific. A consumer's own `<dependencyManagement>` covers that.
* No coverage threshold (JaCoCo `check` goal) — wiring the tool is this parent's job; deciding "how much
  coverage is enough" is a per-consumer (or a separate agent-core Task's) decision.
* No groupId/artifactId convention for consumer artifacts — only this parent's own coordinates are
  fixed.

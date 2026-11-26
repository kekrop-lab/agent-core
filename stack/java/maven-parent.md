# Java Stack — Consuming the Published Parent POM

Stack-specific instance of "how a Java-stack consumer takes agent-core's own build configuration as a
resolvable artifact instead of transcribing it". This file is consumer-facing: it documents
`<parent>`, registry resolution, and the Spring Boot constraint for whoever adopts `stack/java` in a
real Java project. It does not carry the artifact's own definition — that is `pom.xml` at the root of
`kekrop-lab/agent-core/instructions` (this repository), which is this file's source of truth; if the two
ever disagree, `pom.xml` wins and this file is stale.

## What gets published, and where

* Coordinates: `com.kekrop-lab.agent-core:agent-core-parent`, packaging `pom`.
* **The artifact version equals the release tag version, always** — `vX.Y.Z` publishes `X.Y.Z`. One
  numbering scheme, never a second one; there is no independent "parent POM version" to track.
* Published to **this GitLab instance's own Maven Package Registry**, on this (private) project — the
  same host and numeric project id every role in this repository already reads from
  `.claude/project_params.md#tracker-coordinates` (`http://localhost:8929`, project id `3` at the time of writing; treat
  `project_params.md` as authoritative if this file and that one ever disagree). This is NOT published to
  the public `gitlab.com` mirror `scripts/publish-release.sh` pushes the tree to — that script mirrors
  git history and the `install.sh` release asset only, never a Package Registry artifact. A consumer of
  this parent POM is therefore, by construction, a project living on the SAME private GitLab instance —
  typically a sibling project under the `kekrop-lab` group.
* Published by the `publish-maven-parent` CI job (`.gitlab-ci.yml`), on a `vX.Y.Z` tag pipeline of this
  project, alongside the pre-existing `publish-release` job. It runs `mvn deploy -Drevision=<tag without
  the leading v>` — never a hand-edited version in `pom.xml` itself (see that file's own header for the
  `${revision}` / flatten-maven-plugin mechanics this parent both prescribes for consumers AND uses on
  itself).

## Setting `<parent>`

```xml
<parent>
  <groupId>com.kekrop-lab.agent-core</groupId>
  <artifactId>agent-core-parent</artifactId>
  <version>X.Y.Z</version> <!-- the SAME vX.Y.Z tag you vendored stack/java at, WITHOUT the leading v (tag vX.Y.Z publishes artifact version X.Y.Z) — never a range — the parent POM is published by that tag's own pipeline, so tying the two together is the one substitution that cannot go stale -->
  <relativePath/> <!-- resolve from the repository below, not a sibling checkout -->
</parent>
```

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

## Resolving the registry (read side)

Add the repository (read-only is enough for a consumer — only `publish-maven-parent`'s CI job deploys).
**This URL is a fact about wherever YOU host the publishing project, not a literal value to copy** —
`stack/**` is portable layer content vendored into unrelated projects, and a lab-specific host plus a
lab-specific numeric project id have no business surviving in an example a consumer takes verbatim:

```xml
<repositories>
  <repository>
    <id>gitlab-maven</id>
    <url>https://<your-gitlab-host>/api/v4/projects/<numeric-project-id>/packages/maven</url>
  </repository>
</repositories>
```

Substitute your own GitLab instance's host and the publishing project's numeric id (for
`kekrop-lab/agent-core/instructions` itself those are recorded in `.claude/project_params.md#tracker-coordinates` —
`http://localhost:8929` / project id `3` at the time of writing — but that pair is this repository's
OWN instance, not a general-purpose value; do not hardcode it into your build).

**Caveat — resolving this registry from a consumer's own CI on the SAME GitLab instance as the
publishing project:** the externally-visible host you substitute above (whatever a plain browser or
`git clone` uses) is not guaranteed to be reachable from *inside* a runner job's own container network.
On a self-hosted instance it commonly is not — the job container can resolve that same host name to
itself rather than to the GitLab host, a deterministic connect failure, not a flake. (This project hit
exactly this bug in its own `publish-maven-parent` CI job resolving `${env.CI_API_V4_URL}`, and fixed it
by preferring a project CI/CD variable that names an address the runner's own network can actually
reach — see `.gitlab-ci.yml`'s `publish-maven-parent` job and `project_params.md#release-and-versioning`'s
`PRIVATE_API_V4_URL_OVERRIDE` for the concrete recipe.) If your consumer CI job cannot reach the
substituted host above, provision an equivalent override variable naming an address your own runner's
job containers CAN reach, and read that instead of the plain external host — never assume the
externally-visible host works from inside a job container without checking.

Credentials, in the consumer's own `settings.xml` (never committed — this is a local/CI secret exactly
like every other PAT this toolchain uses, `.claude/workflow.md#agent-identities`):

```xml
<servers>
  <server>
    <id>gitlab-maven</id> <!-- MUST match the <repository> id above -->
    <configuration>
      <httpHeaders>
        <property>
          <name>Private-Token</name> <!-- or "Job-Token" inside this instance's own CI -->
          <value>${env.GITLAB_TOKEN}</value>
        </property>
      </httpHeaders>
    </configuration>
  </server>
</servers>
```

* **Local/manual build:** a personal or project access token (`read_api` scope is enough to resolve) as
  `Private-Token`.
* **A consumer project's own CI, on this same GitLab instance:** `CI_JOB_TOKEN` as `Job-Token` — no
  extra CI/CD variable to provision — **provided this project's job-token allowlist permits the
  consumer project to use it** (Settings > CI/CD > Job token permissions on THIS project, `kekrop-lab/
  agent-core/instructions`); that allowlist entry is a one-time Maintainer action on this project, not
  something a consumer's own settings can grant itself.
* GitLab's `httpHeaders` mechanism (not `<username>`/`<password>`) is required either way — this
  registry does not accept HTTP Basic auth for these token types.

## The Spring Boot constraint — read this before reaching for `spring-boot-starter-parent`

**Maven allows exactly one `<parent>`.** A consumer that wants both this parent's build-gate
configuration AND Spring Boot's own defaults cannot declare `spring-boot-starter-parent` as `<parent>`
too — that would silently discard everything `agent-core-parent` wires (the compiler gate, `-Werror`
included). The resolution is: **this parent stays `<parent>`, and Spring is pulled in as a BOM import**
in `<dependencyManagement>` instead of `spring-boot-starter-parent`:

```xml
<parent>
  <groupId>com.kekrop-lab.agent-core</groupId>
  <artifactId>agent-core-parent</artifactId>
  <version>X.Y.Z</version> <!-- the SAME vX.Y.Z tag you vendored stack/java at, WITHOUT the leading v (tag vX.Y.Z publishes artifact version X.Y.Z), per the note above -->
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
Java check bound into the build directly, neither of which needs this pom, its registry, or its
`<parent>` chain. See `agent-layer.md` for the full contract.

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

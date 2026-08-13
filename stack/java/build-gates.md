# Java Stack — Maven Build Gates & Version Single-Sourcing

Stack-specific instance of the build-gate and versioning template the `devops`/Architect roles rely on;
those roles reach this file through this layer's `index.md` (see `README.md` here). Project-specific
mechanics (which pom, which module map, the exact release-verification recipe) stay in the consumer's
own `project_patterns.md` and its release rules — this file carries only the Maven-generic template.

**agent-core (this repository) now publishes this exact configuration as a resolvable `pom`-packaging
parent POM** (Task #107) — a consumer on the same GitLab instance can inherit it via `<parent>` instead
of transcribing the recipe below by hand. See `maven-parent.md` for `<parent>`, registry resolution and
the Spring Boot constraint; the recipe below stays the authoritative template either way (the parent's
own `pom.xml`, at this repository's root, is one concrete instance of it, publishing itself).

## Compiler gate: "zero warnings" measured under `-Xlint:all` + `-Werror`

* Configure `maven-compiler-plugin` **once**, in your root `pom.xml`'s `<pluginManagement>`, with
  `<compilerArgs>-Xlint:all,-processing</compilerArgs>` plus `-Werror`. Every module inherits it, so a
  plain `mvn test` measures the bar, and a warning **fails** the build instead of merely printing — the
  compiler leg is machine-enforced locally, before every commit, not read by eye. Making it enforced in
  the merge-checkpoint pipeline as well is a separate, project-side obligation (`workflow.md` §5): since
  Task #105 this stack layer ships that CI job itself — `stack/java/ci/java-verify.yml` (see below) runs
  `mvn verify`, which measures this gate too — so a consumer vendoring `stack/java` gets **runs in CI**
  by construction, with nothing further to wire; record that state (or a deliberate deviation from it)
  in `project_params.md` ("Quality gate commands").
* **Do NOT try to pass this flag on the command line.** `-DcompilerArgument` has no user property and
  is silently ignored; `-Dmaven.compiler.compilerArgs` does not exist. The pom is the only route — a
  "0 warnings" run obtained any other way is a false negative.
* **Two recorded exclusions/limits, so the gate is never read as stronger than what it delivers:**
  * **`-processing` is excluded.** It fires for every annotation no processor claims — including ones
    no processor is ever meant to claim, and for an `@AutoService`-style processor that runs and does
    emit its output but conventionally returns `false` from `process()`. It reports "not claimed", not
    "not processed", so it is structurally unable to reach zero and would only train you to ignore the
    gate.
  * **The `path` category is inert** under Maven's default in-process (`javax.tools`) compilation —
    file-manager diagnostics are not emitted. Enforcing it needs `<fork>true</fork>`, a separate
    decision with its own build-time cost.
  * Every other lint category is live — verify with a positive control (a deliberately dirty input),
    never assume zero from a quiet build.
* **The IDE-inspection leg is a separate, heavier gate** (a full static-analysis / "Inspect Code" run)
  that fires at merge/freeze/release checkpoints, not per commit — a multi-minute analysis demanded
  on every commit is not honoured in practice, and an unmeasurable gate is worse than no gate. Wire it
  into CI on the merge-request pipeline; the exact tool/command and known-noise triage list are
  project-specific and live in the consumer's own docs.

## CI job: `stack/java/ci/java-verify.yml`

* This layer ships its own CI verify-gate job, `java-verify` (Task #105), spliced by `bootstrap.sh`
  into the consumer's `.gitlab-ci.yml` managed block exactly like any other `<layer>/ci/*.yml` fragment
  (`docs/reference.md`, "The layer seam"). It runs `mvn -B -e verify`, closing both the compiler gate
  above and the surefire/failsafe test gate below in one job — see `stack/java/testing.md` for what
  counts as green and the CI-reproducibility flags (`-B`, `--no-transfer-progress`, the `~/.m2` cache)
  the job wires by default.
* **Parameterization.** The build image, the Maven invocation flags, and the dependency-cache path are
  job-level `variables:`/`cache:` DEFAULTS, never hardcoded — a consumer overrides one by setting a
  CI/CD variable of the same name (project Settings, a pipeline schedule, or a manual/API pipeline run:
  GitLab treats all three as one precedence tier, above a job's own YAML-level `variables:`). Editing
  inside the managed block itself is never an option — it is regenerated verbatim on every sync.
* **This override direction was verified with a live pipeline run on this GitLab CE**, not asserted from
  memory (a project constraint of Task #105) — see `stack/java/ci/java-verify.yml`'s own header comment
  for the exact probe (disposable scratch branch, `POST /pipeline` `variables[]`, before/after job
  traces) and its one caveat (a persisted Settings-level project variable specifically wasn't reachable
  from a Developer-scoped token; the tested channel sits in the same documented precedence tier, above
  YAML defaults, as that one).

## Test-execution gate: surefire (unit) + failsafe (integration)

* `maven-surefire-plugin` runs unit tests (`*Test`, `stack/java/testing.md`) bound to the default
  `test` phase automatically — no `<executions>` needed, only a version pin so JUnit 5 (Jupiter)
  provider auto-detection is guaranteed available.
* `maven-failsafe-plugin` runs integration tests (`*IT`, `stack/java/testing.md`) but is **not** bound
  to the default lifecycle: a module with integration tests opts in with a bare `<plugin>` declaration
  (groupId + artifactId, no version, no `<executions>`) in its own `<build><plugins>`, wiring the
  `integration-test` + `verify` goal bindings. A module with none simply never declares it — failsafe
  is a no-op plugin that was never invoked, not a gate that ran and found nothing.
* **`verify`, not `test`, is the CI oracle command** (`stack/java/testing.md`): `mvn test` stops before
  failsafe's `integration-test`/`verify` goals ever run, so a pipeline gated on `test` alone silently
  never runs the `*IT` suite even where one is opted in. `stack/java/ci/java-verify.yml` runs `verify`
  for exactly this reason.
* **Inherited automatically from the published parent POM** (`stack/java/maven-parent.md`, Task #107):
  a consumer that takes `agent-core-parent` as `<parent>` gets both plugins' version pins and
  failsafe's goal bindings with no further declaration beyond the bare opt-in above — see that file
  for the exact `<parent>` block and registry resolution.
* **Fallback for a project that cannot re-parent** (a second `<parent>` is impossible in Maven — see
  `maven-parent.md`'s Spring Boot constraint for the common reason one can't): paste this into your own
  root `pom.xml`'s `<pluginManagement>`, alongside the compiler-gate configuration above, then opt a
  module with integration tests into failsafe the same bare-declaration way as an inherited consumer
  would:

  ```xml
  <build>
    <pluginManagement>
      <plugins>
        <plugin>
          <groupId>org.apache.maven.plugins</groupId>
          <artifactId>maven-surefire-plugin</artifactId>
          <version>X.Y.Z</version> <!-- pin an actual current release, from https://search.maven.org/artifact/org.apache.maven.plugins/maven-surefire-plugin -->
        </plugin>
        <plugin>
          <groupId>org.apache.maven.plugins</groupId>
          <artifactId>maven-failsafe-plugin</artifactId>
          <version>X.Y.Z</version> <!-- pin an actual current release, from https://search.maven.org/artifact/org.apache.maven.plugins/maven-failsafe-plugin -->
          <executions>
            <execution>
              <id>integration-tests</id>
              <goals>
                <goal>integration-test</goal>
                <goal>verify</goal>
              </goals>
            </execution>
          </executions>
        </plugin>
      </plugins>
    </pluginManagement>
  </build>
  ```

  This is a snapshot of `pom.xml`'s own `<pluginManagement>` at the root of
  `kekrop-lab/agent-core/instructions` (the parent's actual source of truth) — re-check that file for the
  current plugin versions rather than trusting this copy to stay current.

## Version single-sourcing: `<revision>` + `flatten-maven-plugin`

* The reactor version lives in **one place**: a `<revision>` property in the root `pom.xml`. Every
  module inherits it (`<parent><version>${revision}</version></parent>`); intra-reactor dependencies
  reference `${project.version}`, never a literal version.
* `flatten-maven-plugin` (`flattenMode = resolveCiFriendliesOnly`) rewrites `${revision}` to a
  **literal** version in the installed/published poms, so downstream consumers can resolve them —
  the unresolved property form is a Maven-internal convenience only.
* **Bumping the version = editing the one `<revision>` line**, plus keeping `flatten-maven-plugin`
  intact; nothing else in the reactor should ever hold a literal version.

## `-SNAPSHOT` convention

* Between releases, your trunk sits on `X.Y.Z-SNAPSHOT` and the version line is **not** touched during
  normal development.
* A `-SNAPSHOT` version is **never tagged** — it is by definition mutable, still moving. Tag only a
  release commit that has dropped the `-SNAPSHOT` suffix.

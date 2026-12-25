# Java Stack — Maven Build Gates & Version Single-Sourcing

Stack-specific instance of the build-gate and versioning template the `devops`/Architect roles rely on;
those roles reach this file through this layer's `index.md` (see `README.md` here). Project-specific
mechanics (which pom, which module map, the exact release-verification recipe) stay in the consumer's
own `project_patterns.md` and its release rules — this file carries only the Maven-generic template.

**agent-core (this repository) now publishes this exact configuration as a resolvable `pom`-packaging
parent POM** — a consumer can inherit it via `<parent>` instead
of transcribing the recipe below by hand. See `maven-parent.md` for `<parent>`, the parent's version and
the Spring Boot constraint; the recipe below stays the authoritative template either way (the parent's
own `pom.xml`, at this repository's root, is one concrete instance of it, publishing itself).

## Compiler gate: "zero warnings" measured under `-Xlint:all` + `-Werror`

* Configure `maven-compiler-plugin` **once**, in your root `pom.xml`'s `<pluginManagement>`, with
  `<compilerArgs>-Xlint:all,-processing</compilerArgs>` plus `-Werror`. Every module inherits it, so a
  plain `mvn test` measures the bar, and a warning **fails** the build instead of merely printing — the
  compiler leg is machine-enforced locally, before every commit, not read by eye. Making it enforced in
  the merge-checkpoint pipeline as well is a separate, project-side obligation (`workflow.md#commit-discipline`): since
  this stack layer ships that CI job itself — `stack/java/ci/java-verify.yml` (see below) runs
  `mvn verify`, which measures this gate too — so a consumer vendoring `stack/java` gets **runs in CI**
  by construction, with nothing further to wire; record that state (or a deliberate deviation from it)
  in `project_params.md#quality-gate-commands`.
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
  that fires at the release checkpoint only, not on task-branch MRs or per commit — a multi-minute
  analysis demanded on every commit is not honoured in practice, and an unmeasurable gate is worse than
  no gate. This layer ships `java-qodana` (see `ci/qodana.yml`) as the IDE-inspection
  producer; a consumer's own release-verification recipe stays project-specific and lives in the
  consumer's own docs. **`java-qodana` is this layer's entire expensive tier — it ships no dedicated
  SAST, DAST or end-to-end check:** Qodana carries some security-flavoured inspections as part of its
  general static analysis, but that is not the same as a dedicated security or end-to-end gate, and a
  consumer must not read "the expensive tier is covered" as "security scanning is covered".
  
  **Three-case rule.** The expensive tier runs on exactly three pipelines (see `ci/qodana.yml`'s header
  for the full reasoning): (1) the release branch's own push pipeline — fires at cut time, before any MR
  exists, giving the release lead time to absorb findings; (2) that release branch's merge-request
  pipeline to the default branch — the one that `only_allow_merge_if_pipeline_succeeds` gates the merge
  on; (3) the release tag's own pipeline — where publish/deploy runs (the release plan's publish step), so a red
  expensive-tier result blocks shipping by gating the publish/deploy job's `needs:`. Case 3 is not
  redundant with case 2: the default branch can move between the release MR landing and the tag being cut,
  so other merges can ship in that window without running through this job unless case 3 exists. When
  the tag commit's tree IS the tree of the release MR's head and `java-qodana` succeeded in that MR's
  own pipeline, case 3 finishes the job at once, naming that pipeline (the verified-tree probe, see "Verified-tree
  probe" in `stack/java/README.md`); otherwise it runs in full. `java-verify` reads the same verdict on
  the tag and release merge-request pipelines, and the probe judges each of the two jobs on its own. An
  MR-pipelines-only consumer (one that does not wire branch-creation pipelines in `.gitlab-ci.yml`) has
  cases 2 and 3; a full consumer has all three.
  
  **Operational consequence of case 3.** If the expensive tier is red on the tag pipeline, publishing is
  blocked (the publish/deploy job's `needs:` prevents it from starting) and the tag already exists in git.
  A red result on the tag is possible only when the trees differ (the default branch moved after the
  release MR merged) or the probe could not prove the tree verified; an identical, verified tree relies
  on the release MR pipeline's verdict instead of a run of its own.
  This leaves a recoverable but visible state: "tag cut, nothing published". Recovery requires fixing the
  underlying issue and committing that fix to the release branch. Re-using the same tag requires either
  force-pushing the tag or deleting it, both of which are destructive operations needing explicit
  authorization (the `git-bans-guard` hook blocks a force-push); they are not routine steps of this gate.
  The authorized paths are: (1) get explicit authorization, push a fix commit to the release branch
  normally, then force-push (or delete and re-create) the tag to point at the new commit, and re-cut the
  tag pipeline — or (2) leave this tag as a stopped state and cut the next tag at your next release cycle
  (possibly with a patch version bump, per your SemVer policy). Authorization applies only to the tag
  operation, which is the destructive step; the fix commit itself is a routine push. This document records
  what state is possible and will be observed, never that it automatically resolves.

## Consumer Platform Prerequisites (for the IDE-inspection gate)

The release-checkpoint gate is only enforceable through three platform settings, all required for the gate to be genuine — without them, a red expensive-leg result blocks nothing and the whole design degrades to "someone will notice". Each is recorded with what breaks if it is skipped:

### 1. Require passing pipeline before merge (`only_allow_merge_if_pipeline_succeeds`)

**What breaks if skipped:** the release MR merges even if its pipeline is red.

The release branch's MR-to-default pipeline is wired by the `java-qodana` rule (case 2 in `ci/qodana.yml`) to include the expensive leg. GitLab's `only_allow_merge_if_pipeline_succeeds` setting gates the merge on that pipeline's status: a red pipeline blocks the merge with a `405` response; a green one allows it (measured on GitLab CE 19.2.0 — behaviour keyed on the MR's HEAD pipeline). An MR-pipelines-only consumer (no branch-creation pipelines wired in `.gitlab-ci.yml`) only sees case 2, deferring the expensive tier to MR-open time; the platform gate still applies.

**API call:**

```bash
glab api --method PUT "projects/<project-id>" \
  -f "only_allow_merge_if_pipeline_succeeds=true"
```

### 2. Protect the release tag pattern

**What breaks if skipped:** a dispatched execution identity can cut a release, bypassing your role-based access controls.

Execution identities in dispatched sessions run at Developer role by design (`workflow.md#agent-identities`, "Privileged operations above the execution level"). Creating a tag requires that identity to have "Maintainer or above" on the repository itself (measured on this GitLab CE, tested by creating a `v*`-patterned tag as Developer and receiving "403 Forbidden"). Protecting the `v*` pattern to "Maintainer and above" completes the access control — one part via the role level, one part via the tag pattern. An unprotected tag pattern silently allows a Developer to create it anyway.

**API call:**

```bash
glab api projects/<project-id>/protected_tags -f name='v*' \
  -f create_access_level=40
```

(Access level 40 = Maintainer. See [GitLab member roles](https://docs.gitlab.com/ee/user/permissions.html) for other levels if needed.)

### 3. Wire publish/deploy `needs:` the expensive jobs

**What breaks if skipped:** a red expensive-leg result still ships.

The release MR gate gating the merge does not prevent a tag pipeline's publish/deploy from running — the tag could have been created against a red pipeline (if tag protection is not in place) or the merge could have happened before the gate existed (if a legacy workflow predates this architecture). A second, independent rubric ensures nothing ships on red: your publish or deploy job explicitly `needs:` the expensive jobs and waits for their success before starting. Test this by forcing an expensive job to fail on your release branch and verifying that your publish does not run (because the `needs:` dependency prevents it from starting), not "waiting for upstream pipeline".

No code example needed — this is a standard GitLab `needs:` feature. Record which expensive jobs your own pipeline includes and `needs:` them in your publish/deploy job (for `java-qodana`, the job name is `java-qodana`).

<!-- id: ci-job-stack-java-ci -->
## CI job: `stack/java/ci/java-verify.yml`

* This layer ships its own CI verify-gate job, `java-verify`, spliced by `bootstrap.sh`
  into the consumer's `.gitlab-ci.yml` managed block exactly like any other `<layer>/ci/*.yml` fragment.
  It runs `mvn -B -e verify`, closing both the compiler gate
  above and the surefire/failsafe test gate below in one job — see `stack/java/testing.md` for what
  counts as green and the CI-reproducibility flags (`-B`, `--no-transfer-progress`, the `~/.m2` cache)
  the job wires by default.
* **Parameterization.** The build image, the Maven invocation flags, and the dependency-cache path are
  job-level `variables:`/`cache:` DEFAULTS, never hardcoded — a consumer overrides one by setting a
  CI/CD variable of the same name (project Settings, a pipeline schedule, or a manual/API pipeline run:
  GitLab treats all three as one precedence tier, above a job's own YAML-level `variables:`). Editing
  inside the managed block itself is never an option — it is regenerated verbatim on every sync.
* **This override direction was verified with a live pipeline run on this GitLab CE**, not asserted from
  memory — see `stack/java/ci/java-verify.yml`'s own header comment
  for the exact probe (disposable scratch branch, `POST /pipeline` `variables[]`, before/after job
  traces) and its one caveat (a persisted Settings-level project variable specifically wasn't reachable
  from a Developer-scoped token; the tested channel sits in the same documented precedence tier, above
  YAML defaults, as that one).

## CI jobs: `java-qodana` and the branch-pipeline dependency

The `java-qodana` job (see `ci/qodana.yml`) implements the three-case rule above. Case 1
depends on a consumer wiring **branch-creation pipelines** in its own `.gitlab-ci.yml` — i.e. a top-level
`workflow:` block that includes `push` events on branches (not only MR pipelines). A consumer with
MR-pipelines-only setup has case 1 silently absent from its lifecycle: no branch pipeline fires when the
release branch is cut, and the first expensive-tier run does not occur until case 2 — the release MR
opens. This is a valid configuration, just one the consumer should be aware of. An MR-pipelines-only
consumer still gets cases 2 and 3: the merge gate (case 2) and the publish/deploy blocker (case 3) both
hold.

<!-- id: test-execution-gate-surefire-failsafe -->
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
* **Inherited automatically from the published parent POM** (`stack/java/maven-parent.md`):
  a consumer that takes `agent-core-parent` as `<parent>` gets both plugins' version pins and
  failsafe's goal bindings with no further declaration beyond the bare opt-in above — see that file
  for the exact `<parent>` block and the parent's version.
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

<!-- id: format-gate -->
## Format gate: Spotless + google-java-format (AOSP)

* **What it is.** `agent-core-parent` declares the Spotless Maven plugin in `<build><plugins>` (not in
  `pluginManagement`), so every child is gated with no declaration of its own. It runs
  google-java-format in the `AOSP` style (4-space indent, 100 columns) with the formatter's own import
  ordering and unused-import removal. Javadoc is never reflowed (`formatJavadoc` false) and string
  literals are never rewrapped (`reflowLongStrings` false).
* **The gate.** The `check` goal is bound to `verify`: `mvn verify` ends in BUILD FAILURE on an
  unformatted file and the message names it. **The fix is `mvn spotless:apply`**, then `mvn verify`
  again. The Coder and QA run it before every commit (`testing.md#format-gate`).
* **Versions are properties of the parent**, exact, bumped by redeclaring them in the consumer's own
  `<properties>` with no new agent-core tag:

  | Property | Default | Meaning |
  |---|---|---|
  | `spotless.version` | `3.12.0` | the Spotless Maven plugin |
  | `google-java-format.version` | `1.28.0` below Java 21, `2.0.0` on Java 21 or newer | the formatter |
  | `spotless.check.skip` | `false` | `true` skips the `check` goal only |

* **The build JVM decides the formatter.** google-java-format 2.x needs a build JVM of Java 21 or
  newer; on an older JVM Spotless refuses it, so the parent defaults to `1.28.0` there. Only 2.x
  formats the newest Java syntax (a module import declaration among it); a project that writes it
  builds on a JVM that can compile it, which is 21 or newer.
* **`spotless.check.skip` is an escape hatch, not the adoption path.** It skips the check and nothing
  else (`spotless:apply` still works). Adopt the gate on an existing tree by running
  `mvn spotless:apply` once over the whole tree in one formatting-only commit, listed in
  `.git-blame-ignore-revs`.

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
* **The trunk never sits on a released number, either.** The bullet above rules out tagging a moving
  version; this one rules out the mirror mistake — leaving the trunk on the just-released, unsuffixed
  number once the tag exists, which makes a jar built from the trunk version-indistinguishable from the
  published release. The checklist step that keeps this true is a Java-stack addition, not a numbered
  step of `workflow.md#release-and-versioning` itself (see below), but the invariant belongs here, next to the convention
  it protects.

## Post-tag obligation (bound to `workflow.md#release-and-versioning`, not a numbered step there)

* Once the release plan's tag-and-release step (the tag) exists — cut from a commit that already dropped the
  `-SNAPSHOT` suffix, per the convention above — set the trunk's `<revision>` to the next
  `X.Y.Z-SNAPSHOT`: one patch above the version just tagged, unless a different next bump was already
  agreed. This is what puts the trunk back into development and restores the distinguishability the
  bullet above names.
* **A chore Task, created by the Architect once the tag exists; its `<revision>` bump implemented by
  DevOps; merged by the Architect — the ordinary task-branch + MR mechanism, not a direct trunk
  commit.** The Architect creates that chore Task and cuts its task branch from the freshly-tagged
  trunk commit — Task and branch creation stay the Architect's exclusive authority (`workflow.md#status-lifecycle`,
  workflow.md#branch-per-task), and this obligation creates no exception to it. DevOps implements the `<revision>` bump on that
  branch, pushes it, and hands off — same as any other change (`workflow.md#merge-gate`); DevOps does not touch
  the default branch. The Architect then merges that branch back onto the default branch, exactly as
  `workflow.md#release-and-versioning` assigns the rest of that checklist and as `core/skills/devops/SKILL.md#scope` and `core/skills/devops/SKILL.md#release-and-versioning` bar an
  execution role from the default branch in general.
* **Deliberately not a numbered step in `core/workflow.md#release-and-versioning` itself:** a consumer with no build
  system has no trunk version to bump, and that portable checklist must not grow a step most projects
  skip. This obligation lives here, in the Java stack layer, and binds only a consumer that vendors it —
  a project's own `workflow_overrides.md#release-override` is where it records having adopted (or displaced) this
  bullet, the same way it records any other stack-specific addition to that checklist.

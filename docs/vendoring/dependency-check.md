### VEN-DEPCHK-1 — The vendored `java-dependency-check` job exists on no pipeline unless `JAVA_DEPENDENCY_CHECK` is `"true"`
- **kind:** req

`stack/java/ci/dependency-check.yml` defines the job `java-dependency-check`. Every one of its `rules:` cases requires `$JAVA_DEPENDENCY_CHECK == "true"` in addition to its own pipeline condition, so a consumer that does not set the variable gets no such job on any pipeline.
The variable is set in the `.java-dependency-check-project` hook's `variables:` block or as a CI/CD variable of the same name. A consumer that does not vendor `stack/java` gets neither the job nor the hook, and a consumer of `stack/java` that does not opt in sees an unchanged set of jobs.

### VEN-DEPCHK-2 — `java-dependency-check` runs on exactly two release-checkpoint cases and never on a merge-request pipeline
- **kind:** req
- **depends:** VEN-DEPCHK-1, UI-WEB-142

Besides the exclusion rule of UI-WEB-142, which stands first, and the opt-in condition of VEN-DEPCHK-1, its `rules:` cases are exactly two: a push to a `chore/release-vX.Y.Z` branch and a push of a `vX.Y.Z` tag. It never runs on a task branch, on a merge-request pipeline, or on the release branch's own merge request, because GitLab CE does not expose a protected CI/CD variable such as the NVD API key to a merge-request pipeline.

### VEN-DEPCHK-3 — `java-dependency-check` extends its defaults and then the project hook, and bootstrap seeds the hook
- **kind:** req
- **depends:** TOOL-PHOOK-2

The job has `extends: [.java-dependency-check-defaults, .java-dependency-check-project]` in that order, so a value set in the hook overrides a default of the same name. `bootstrap.sh` seeds `.java-dependency-check-project` as an empty hook in the consumer's `.gitlab-ci.yml` outside the managed block, by the `.<job>-project` naming convention, and never touches an existing one.

### VEN-DEPCHK-4 — The `java-dependency-check` job caches the NVD database and always uploads its report
- **kind:** req

The job keeps the NVD database and the local Maven repository in a CI cache, so a run does not download them again. The cache is saved with `when: always`, so a run that fails the CVSS gate still keeps the downloaded NVD database.
Its report is an artifact uploaded with `when: always`, so a run that fails the CVSS gate still delivers the report.

### VEN-DEPCHK-5 — The dependency-check invocation passes the CVSS 7 gate explicitly on the command line
- **kind:** req

The Maven invocation passes `-DfailBuildOnCVSS=7` itself, so a consumer that opts in without inheriting `agent-core-parent` still fails the build on a finding of CVSS 7 or higher. The plugin's own default of 11 never fails, and without the explicit value such a consumer would be silently green.

### VEN-DEPCHK-6 — The CI job and the local script run one invocation, defined in the script under `stack/java/tooling/`
- **kind:** req
- **depends:** VEN-DEPCHK-5

The dependency-check Maven command line, with the gate values of VEN-DEPCHK-5, is written once, in the local-run script `stack/java/tooling/dependency-check.sh`. The `java-dependency-check` job calls that script and does not repeat the command line, so the CI run and a local run cannot drift apart.

### VEN-DEPCHK-7 — `agent-core-parent` manages the `dependency-check-maven` plugin with the shared gate values and leaves it inert
- **kind:** req

The `pluginManagement` of `pom.xml` carries `org.owasp:dependency-check-maven` with goal `aggregate`, `failBuildOnCVSS` 7, `skipTestScope` set, `suppressionFile` `dependency-check-suppressions.xml`, and the NVD API key as an environment-variable name through `nvdApiKeyEnvironmentVariable`. Nothing runs until a consumer invokes the goal.
The suppressions file content and the per-module `dependency-check.skip` stay in the consumer's own pom and repository, never in the parent.

### VEN-DEPCHK-8 — The `dependency-check-maven` version is the `dependency-check.version` property, which a consumer overrides in its own pom
- **kind:** req
- **depends:** VEN-DEPCHK-7

The parent's `<properties>` declares `dependency-check.version` with a working default, and the managed plugin takes its version from it. A consumer bumps the plugin by redeclaring that property in its own pom, with no new agent-core tag needed.
The default is 12.2.2, deliberately below the newest 13.x line, because 13.x rejects every NVD call made without an API key (observed on 13.0.0). A consumer that has an NVD API key may redeclare the property with a 13.x version.

### VEN-DEPCHK-12 — Without `agent-core-parent`, the script and the CI job fall back to the parent's default plugin version
- **kind:** req
- **depends:** VEN-DEPCHK-8, VEN-DEPCHK-6

When no `dependency-check.version` resolves in the consumer's project, the local-run script and the `java-dependency-check` job use the same version as the parent's default of VEN-DEPCHK-8 instead of letting Maven pick the newest release. The fallback value is the same one in both, because they share the invocation of VEN-DEPCHK-6.
An explicit `DEPENDENCY_CHECK_PLUGIN_VERSION` environment variable wins over the fallback.

### VEN-DEPCHK-9 — The NVD API key appears in vendored files only as an environment-variable name, never as a value
- **kind:** req

The parent POM, the CI fragment and the local-run script name the variable that holds the NVD API key and never carry its value. The CI job reads it from the consumer's CI/CD variables; the local script takes the variable name as a flag or environment variable, with no hardcoded default value for the key.

### VEN-DEPCHK-10 — The local-run script takes consumer inputs as flags or environment variables and prints the verdict and report path
- **kind:** req
- **depends:** VEN-DEPCHK-6

`stack/java/tooling/dependency-check.sh` is a bash script that also runs under Git Bash on Windows. The Maven settings file and the NVD key variable name are flags or environment variables, never hardcoded. The NVD cache lives outside the working tree.
It runs the invocation of VEN-DEPCHK-6, prints a green or red verdict and the path of the report, and exits non-zero when the gate fails.

### VEN-DEPCHK-11 — The dependency-check tooling never writes or edits a suppression entry
- **kind:** req

Neither the local-run script nor the CI job creates or changes an entry of the consumer's suppressions file. Triage of a finding, an upgrade or a suppression, is the consumer's own decision.

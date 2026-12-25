# Java Stack — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/java` into a
consumer, not for a role at work time — a role reads `index.md` (the machine-facing routing table)
and the individual `*.md` files it points at instead. See each execution role's `core/skills/<role>/SKILL.md#start` (the Architect's SKILL.md keeps the same rule in its own
section) for the generic, stack-agnostic auto-read rule that makes `index.md` load.

## Prerequisites this stack assumes

* **Maven or Gradle**, plus a JDK — the reactor/module layout and which build tool is a
  project-specific choice, but a Java-stack project needs one of them (`devops.md`).
* **Docker**, plus the **Qodana linter image** the project pins — required only for the IDE-inspection
  gate at the release checkpoint, not for everyday work (`qodana.md`, `build-gates.md`).
* **JUnit 5 (Jupiter) and AssertJ** as project test dependencies — the testing constraints in
  `testing.md` assume both are on the classpath; Mockito is assumed available too, for the narrow
  infrastructure-boundary mocking it permits.

## What this layer contains

Eight stack-specific content files, each an instance of a portable `core/` contract for one role
(or, for `agent-layer.md`/`agent-layers.md`, of this layer's own format contract for a third-party
library's Maven-shipped agent rules — the packaging side and the consumer-side pickup,
respectively); four executable CI job fragments; three standalone tool files (two scripts and a
single-file Java program) plus one build resource, all three referenced by path rather than read
as role content; plus the two plug-in files this README belongs to:

| file | portable counterpart it instances |
|---|---|
| `testing.md` | the `qa`/`coder`/`reviewer` test-stack, unit/integration split and execution-oracle contract |
| `build-gates.md` | the `devops`/Architect compiler-gate, surefire/failsafe and version-single-sourcing template |
| `maven-parent.md` | consuming agent-core's own published parent POM: `<parent>`, the parent's own version, the Spring Boot BOM-import constraint |
| `agent-layer.md` | the `devops`/Architect contract for a library publishing its own framework-specific agent rules as a zip artifact next to its jar |
| `qodana.md` | the `devops`/Architect IDE-inspection gate, Docker-on-Windows mechanics, canonical local invocation |
| `devops.md` | the `devops` role's build-tool facts and file-ownership boundary |
| `tech-writer.md` | the `tech-writer` role's doc-comment format and contract vocabulary |
| `agent-layers.md` | the consumer-side pickup of a third-party library's own Maven-shipped agent rules: the `# agent-layers:` manifest key, `tooling/agent-layers-sync.sh`, `ci/agent-layers-sync.yml`, and the Coder bump-then-sync rule |
| `ci/java-verify.yml` | this layer's own CI verify-gate job (`java-verify`) — routed to `devops` via `index.md` like any other content file, AND separately discovered and spliced into a consumer's `.gitlab-ci.yml` by `bootstrap.sh`, like any other `<layer>/ci/*.yml` fragment — the one file here that is both read by a role and executed by CI |
| `ci/qodana.yml` | this layer's own Qodana IDE-inspection producer job (`java-qodana`), following `core/publish-layout.md`'s report-layout contract — same dual nature as `ci/java-verify.yml` above: routed to `devops` via `index.md` AND spliced by `bootstrap.sh` |
| `ci/verified-tree-probe.yml` | this layer's own verified-tree probe job (`java-verified-tree-probe`) on the release tag and release merge request pipelines, which lets a heavy job finish early on a tree an earlier pipeline of the release already verified green — same dual nature: routed to `devops` via `index.md` AND spliced by `bootstrap.sh`; the opt-in contract for a consumer's own heavy jobs is in its header and in "Verified-tree probe" below |
| `ci/agent-layers-sync.yml` | this layer's own agent-layer drift-check job (`java-agent-layers-check`) — same dual nature again: routed to `devops` via `index.md` AND spliced by `bootstrap.sh` |
| `ci/dependency-check.yml` | this layer's own OPT-IN OWASP Dependency-Check job (`java-dependency-check`), on the same release-checkpoint pipelines as `java-qodana` and absent unless the consumer sets `JAVA_DEPENDENCY_CHECK` — same dual nature again: routed to `devops` via `index.md` AND spliced by `bootstrap.sh` |
| `tooling/dependency-check.sh` | the one place the dependency-check Maven command line is written; `ci/dependency-check.yml` calls it and a developer runs it locally — not routed through `index.md` (a script a CI job or a person runs, never content a role reads) |
| `tooling/agent-layers-sync.sh` | the consumer-side sync script `agent-layers.md`/`ci/agent-layers-sync.yml` both point at — not routed through `index.md` at all (it is a script a role/CI job runs, never content a role reads for its own instructions) |
| `tooling/AgentLayerCheck.java` | the single-file, dependency-free build-time sanity check `agent-layer.md` (producer side) and `agent-layers.md` (consumer side) both point at BY PATH — same non-routing as `tooling/agent-layers-sync.sh` above: a program a build/script runs, never content a role reads |
| `tooling/qodana-local.sh` | the consumer-side local run of the Qodana gate, with the same `qodana scan` invocation as `ci/qodana.yml`; `qodana.md` points at it — not routed through `index.md` (a script a role runs, never content a role reads for its own instructions) |
| `agent-layer-assembly.xml` | the `maven-assembly-plugin` descriptor a producer's own `pom.xml` references BY PATH (`agent-layer.md`) to attach the `agent-layer` zip — a build resource, likewise never routed through `index.md` |
| `index.md` | machine-facing role → file routing table (see above) — auto-read |
| `README.md` | this file — human-facing, never auto-read |

No renames: the eight content files keep the names and shapes they already have (or, for
`maven-parent.md`, `agent-layer.md` and `agent-layers.md`, the names they were created with);
`index.md` only routes to them. Every `ci/*.yml` file here is additionally
discovered and spliced by `bootstrap.sh` itself — a mechanism
that walks `<layer>/ci/*.yml` directly and does not go through `index.md` at all, so the `index.md` row
for each of them is purely for a role's own reading, same as any other row.

## Parameterizing `java-verify`

Two channels, and they are NOT interchangeable — each can do something the other cannot:

* **A project CI/CD variable** (project Settings > CI/CD > Variables, a pipeline schedule, or a
  manual/API pipeline run) — the lightest touch, no YAML file to edit. It can only substitute the
  *value* of a variable the job already names: `JAVA_VERIFY_IMAGE`, `MAVEN_CLI_OPTS`, `MAVEN_OPTS`. It
  cannot add a new top-level key (`services:`, `rules:`, `tags:`, `before_script:`) and it cannot touch
  `cache:` at all — that is a job-level mapping, not a variable.
* **The project-owned hook, `.java-verify-project`** — seeded once, empty, outside the agent-core managed
  block on first sync (the seeding mechanism; `bootstrap.sh` never touches it again after that). It is a
  real `extends:` target, so it can do everything the variable channel cannot: add `services:`,
  `tags:`, `before_script:`, or REPLACE (not just widen) `image`, `variables:` or `cache:` wholesale. Use
  it for anything durable; use the CI/CD variable for a one-off value.

**The reactor may lie in a subfolder of the repository.** A project whose root `pom.xml`, Maven wrapper and
`.mvn/` are in the application folder names it in `.claude/project-layout.json`, key `appRoot`
(`{ "appRoot": "app" }`). The Java jobs and scripts then start Maven in the repository root with
`-f <value>/pom.xml`, so a file option of `MAVEN_CLI_OPTS` (for example `-s <settings>`) keeps its meaning
relative to the repository root and an `-f` of your own in `MAVEN_CLI_OPTS` wins. The Java scripts read the
value from the `# app-root:` line of `.claude/instructions.yml`, which the sync of the instructions writes
from the layout file; without the file nothing changes.
The setting as a whole: [Application sources in a subfolder](https://gitlab.com/kekrop-lab/agent-core/instructions/-/blob/master/README.md#application-sources-in-a-subfolder). <!-- check-references: allow -->

**This hook is extended by BOTH `java-verify` AND `java-agent-layers-check`** (`ci/agent-layers-sync.yml`)
— the same `extends: [.java-verify-defaults, .java-verify-project]`, in the same order, on both jobs.
Anything put in this hook therefore applies to both, not only `java-verify`: a
`services:`/`before_script:` entry, or an override of `image`/`variables:`/`cache:`, reaches
`java-agent-layers-check` too, whether or not that was the intent. There is no narrower, `java-verify`-only
hook — if a future need ever calls for one, that is a new decision, not something this hook already does.

**`JAVA_VERIFY_IMAGE` is not optional — the consumer MUST set it.** This layer ships no real
default: `.java-verify-defaults` pins `JAVA_VERIFY_IMAGE` to the placeholder string
`"set-java-verify-image-in-your-java-verify-project-hook"` — never a real image, and never empty. Which
JDK a project builds on is a project coordinate this layer cannot know; the previous silent default
(`maven:3.9-eclipse-temurin-17`) let a consumer building on a different JDK override it through a project
CI/CD variable, so the repository alone read as "17" while the build actually ran on something else, with
no visible trace of that fact anywhere a reader could see it. GitLab Runner resolves `image.name` by its
string value before any `script:` line runs at all, so leaving the placeholder in place fails the job at
**image resolution**, before `mvn verify` is ever invoked, with the runner's own image-pull error naming
the placeholder verbatim (`docker pull "set-java-verify-image-in-your-java-verify-project-hook"` →
`Error response from daemon: pull access denied for
set-java-verify-image-in-your-java-verify-project-hook, repository does not exist or may require 'docker
login'`) — deterministic on any runner, with or without a configured default image in its own
`config.toml`.

**Set it through the hook, not the CI/CD variable, even though the variable channel could technically do
it too.** Prefer `.java-verify-project` here: the hook lives in the repository and is visible to a reader
of the source tree, while a Settings-UI CI/CD variable is not — and which JDK an artifact is actually
compiled against is exactly the kind of fact that belongs where a reader can find it, not hidden behind a
GitLab Settings page only the project's own maintainers can open. Ready to paste (swap in whichever image
your project actually builds on):

```yaml
.java-verify-project:
  variables:
    JAVA_VERIFY_IMAGE: "maven:3.9-eclipse-temurin-21"
```

The image's JDK must be at least the project's effective `maven.compiler.release` (`maven-parent.md`,
"Setting `<parent>`") — an obligation on the consumer to keep the two in agreement, not a check this job
performs; see `ci/java-verify.yml`'s own comment on `JAVA_VERIFY_IMAGE` for the same statement kept next
to the value itself.

### How `extends:` actually merges the hook and the job body

The hook works because `extends:` performs a **deep merge** into hash-valued keys. A job's own key wins
**only on an exact colliding path** — not on the whole mapping. So when the job body declares
`artifacts: paths:` and the hook adds `artifacts: reports: junit:`, both sibling keys merge into a
single `artifacts:` mapping on the final job; the hook does not erase the `paths:` glob, and the job's
own key does not block the `reports:` entry (confirmed live against this GitLab CE's CI Lint API with
six probes, all `valid: true`: a hook declaring `artifacts: reports: junit:` merged into the job's own
`artifacts: paths:` with both present in the compiled `merged_yaml`, and on TODAY'S job a hook declaring
a genuinely colliding `artifacts: paths:` left the vendored `paths` in place — the job's own key won,
confirming a job's own key wins only on that exact collision, never on the whole `artifacts:` mapping. A
separate, rejected proposal to move `artifacts:` itself into the hidden-defaults job showed the opposite
outcome under the same kind of colliding hook: with no job-level key of its own left to collide with,
the hook's `artifacts: paths:` won instead — exactly why that proposal was rejected, since it would have
converted a protected key into one a hook could override).
The same deep-merge applies to `variables:`, `cache:` and any other hash-valued key
(verified through live probes against this GitLab CE's CI Lint API: a job extending parent hooks that
declare `variables: {FOO: a}` while the job itself declares `variables: {BAZ: c}` merges to
`variables: {FOO: a, BAZ: c}`, and the same holds for `cache:` with its nested keys merged intact
rather than clobbered). This means a hook seeded empty, or a hook that never declares a given key,
changes nothing — the job reads exactly as it does today.

### Recipe: Adopting `java-verify` without losing the Tests tab

If you have your own `verify` job and want to replace it with `java-verify`, you can add a `junit`
report entry under `artifacts: reports:` through the hook to keep the merge request's Tests tab working. Start by filling the
`.java-verify-project` hook that `bootstrap.sh` seeded:

```yaml
.java-verify-project:
  variables: {}
  artifacts:
    reports:
      junit: **/target/surefire-reports/TEST-*.xml
    when: always
    expire_in: 30 days
```

The `when: always` is **critical**: the vendored job body declares no `when:`, so its default is
`on_success` — test reports will only upload on a passing job. A hook supplying only `reports: junit:`
therefore publishes nothing when the job fails, exactly when the Tests tab is most useful. `when: always`
uploads the JUnit report regardless of job status. `expire_in:` is a sibling key in the same `artifacts:`
mapping and merges in the same way — you can set your own retention window.

This `reports: junit:` hook feeds the Tests tab and the `executed-tests` step of `release_plan`, which
compares the executed test count of the release branch pipeline with the previous release's.

**The hook's name is part of this layer's contract.** `java-verify.yml`'s own extends: list names it
literally, `.java-verify-project`; renaming it in a future edit here detaches every consumer that has
already filled in their stub under the old name — their file keeps the old key, `bootstrap.sh` seeds a
second, differently-named stub on the next sync, and the two diverge silently, with no error from
either side. Treat the name as a breaking change like any other, never a cosmetic rename.

See `ci/java-verify.yml`'s own header comment for why the job had to be split into a vendored
`.java-verify-defaults` plus the job body itself for the hook to be able to override anything at all
(rather than only add to it), and for the live-instance proof of the `extends:` precedence this relies
on.

<!-- id: parameterizing-java-qodana -->
## The merge request fast path

A merge request that changes only documentation would otherwise run a full `mvn verify` and the agent-layer drift check for files neither reads, once per review round. So `java-verify` and `java-agent-layers-check` declare the paths they read and, **on a merge request pipeline only**, are created only when the merge request changes at least one of them, compared with the default branch. Nothing else changes about a job that runs: it is blocking and has no report-only mode.

* **Everywhere else the jobs run with no filter:** the push to the default branch, a release branch, a tag and a task branch with no merge request. A list that omits a path a job reads is therefore caught on the default branch right after the merge. `java-qodana` and `java-dependency-check` are release-only jobs and are not touched.
* **The price, stated plainly.** A path a job reads that its list omits lets a merge request merge with the job skipped, and the default-branch pipeline turns red right after the merge. The lists err wide for that reason; when it happens, add the path to the variable (below) and fix the finding.
* **`java-verify` always holds, not overridable:** `.gitlab-ci.yml`, `.claude/stack/java/**` (the fragment and the layer's tooling), every `pom.xml`, `mvnw*`, every `.mvn/` directory, every `settings*.xml` (a Maven settings file) and every file of the kinds `java kt kts groovy scala xml properties` at any depth.
* **`java-agent-layers-check` always holds, not overridable:** `.gitlab-ci.yml`, `.claude/instructions.yml` (the `# agent-layers:` line), everything under `.claude/stack/` (the layers the sync wrote), every `pom.xml`, `mvnw*`, every `.mvn/` directory and every `settings*.xml`. It reads no source file and no variable.
* **What depends on your layout, overridable with a variable** (one glob; several directories are written with braces):

| variable | default | read by |
|---|---|---|
| `JAVA_VERIFY_SOURCE_INPUT` | `**/src/**/*` | `java-verify` |

  It covers every file under a `src` directory (sources, resources, test fixtures) of any module. A project whose sources or resources sit elsewhere sets it in the `.java-verify-project` hook, for example `variables: {JAVA_VERIFY_SOURCE_INPUT: "{app,lib}/**/*"}`. Set it in the hook, not as a CI/CD variable: the default lives in the layer's hidden defaults job, and a hook value wins over it by the `extends:` order.
* **How the variable reaches the filter.** Measured on a self-hosted GitLab CE: `rules:changes:paths` expands `$VAR` and `${VAR}` from the variables of the job (the layer's defaults, then your hook). A variable that is undefined matches nothing, so never remove the default, only replace it.
* **A `rules:` in the `.java-verify-project` hook does not replace the filter.** The jobs carry their own `rules:`, and a job's own key wins over the same key of an extended hook (the exact-collision rule above). Use the variable to widen the filter; the hook still reaches both jobs for everything else.

## Parameterizing `java-qodana`

Same two channels as `java-verify` above, same non-interchangeable split: a project CI/CD variable can
only substitute the *value* of `QODANA_IMAGE` or `QODANA_REPORTS_PUBLIC_URL`; the project-owned hook,
`.java-qodana-project` (seeded the same "only when absent" way as `.java-verify-project`), can do
anything durable the variable channel cannot — add `rules:`, `tags:`, `before_script:`, or replace
`image`/`variables:`/`cache:` wholesale, per the same `extends:` deep-merge mechanics `ci/java-verify.yml`
already documents and this job reuses unchanged.

**Qodana scans the repository root, not the application folder.** `java-qodana` and `qodana-local.sh` give
`qodana` the repository working tree and write `qodana/` in the repository root, for every layout. How the
Maven project import behaves when the reactor lies in a subfolder was not measured. After the first run of
a project with a subfolder reactor, look at the dependency-resolution check of the job (the run is refused
as an error when the import left a library unresolved) before trusting a green result.

**`QODANA_IMAGE` is not optional — the consumer MUST set it.** This layer ships no real
default: `.java-qodana-defaults` pins `QODANA_IMAGE` to the placeholder string
`"set-qodana-image-in-your-java-qodana-project-hook"` — never a dated real tag, because agent-core has
no mechanism to track JetBrains' own Qodana releases, and a dated tag written into this layer rots the
moment JetBrains ships the next one, which is what happened to the old central pin. GitLab Runner
resolves `image.name` by its string value before any `script:` line runs at all, so leaving the
placeholder in place fails the job at **image resolution**, before the scan is even attempted, with the
runner's own image-pull error naming the placeholder verbatim (`docker pull
"set-qodana-image-in-your-java-qodana-project-hook"` → `Error response from daemon: pull access denied
for set-qodana-image-in-your-java-qodana-project-hook, repository does not exist or may require 'docker
login'`) — deterministic on any runner, with or without a configured default image in its own
`config.toml`. Set the real value through the `.java-qodana-project` hook that `bootstrap.sh` seeded,
ready to paste (swap in whichever current community tag you want pinned — see
[the tag list](https://hub.docker.com/r/jetbrains/qodana-jvm-community/tags)):

```yaml
.java-qodana-project:
  variables:
    QODANA_IMAGE: "jetbrains/qodana-jvm-community:2026.2"
```

Community edition only, and never a floating `:latest` tag — same two constraints `ci/qodana.yml`'s own
header states and the fail-fast message repeats.

`java-qodana` additionally reads `REPORTS_ROOT` — not a job-declared variable at all, but the tier switch
`core/publish-layout.md` defines: unset, the publish step simply does not run and the report still ships
as an ordinary job artifact; set, the report is also copied into `$REPORTS_ROOT` under that document's
path shape, with `latest/` refreshed and retention pruned. Which value a given GitLab instance's
`REPORTS_ROOT` actually holds, and the report host set up on that instance to mount it, are
project/instance facts this layer carries no opinion on — see `core/publish-layout.md` for the full
contract.

<!-- id: verified-tree-probe -->
## Verified-tree probe (tag and release merge request pipelines)

On a `vX.Y.Z` tag pipeline the job `java-verified-tree-probe` (`ci/verified-tree-probe.yml`, runs
`.claude/tooling/verified-tree-probe.sh`) asks the GitLab API whether the tagged tree was already verified
green by the release merge request's pipeline: a merged merge request from `chore/release-<tag>` into the
default branch exists, the newest pipeline of that merge request itself (source `merge_request_event`, ref
`refs/merge-requests/<iid>/head`) for its head commit is `success`, and the tag commit's tree equals that
head's tree. On a merge request pipeline whose source branch is `chore/release-vX.Y.Z` the same job asks
instead about the newest push pipeline of that branch for the same commit, which must be `success`.
In both cases each job named in `VERIFIED_TREE_JOBS` (default `java-qodana java-verify`) is judged on its
own: the verdict is `verified` when at least one of them succeeded in that pipeline, and one that is
missing, skipped or failed there runs in full and is named in the probe's log line. The probe writes a verdict FILE,
`verified-tree.env`, as a plain artifact (never a dotenv report: a dotenv value is a job variable that a
project or pipeline variable of the same name outranks). On `verified` the file holds
`VERIFIED_TREE_VERDICT`, `VERIFIED_TREE_EVIDENCE_PIPELINE`, `VERIFIED_TREE_NONCE` (the probe's own
`CI_PIPELINE_ID`) and `VERIFIED_TREE_JOBS_VERIFIED`; on `not-verified` only the verdict and
`VERIFIED_TREE_REASON`. It never fails the pipeline: any API error, missing merge
request, red pipeline, no declared job green or tree mismatch is the verdict `not-verified` with a one-line reason in
the job log. It reads with the job token only (the `JOB-TOKEN` header); no credential is provisioned. The
tree comparison uses `git` in the job's own checkout (`git fetch` of the merge request head, then the two
trees), not the compare API, which refuses a job token on the measured instance. The
API host is `VERIFIED_TREE_API_URL`, else `PRIVATE_API_V4_URL_OVERRIDE`, else `CI_API_V4_URL`, so an
instance whose external URL a job container cannot reach sets one of the first two.

`java-qodana` and `java-verify` are wired already: on the tag and release merge request pipelines each
finishes at once with `tree already verified at pipeline <id> (job <name>)` when the verdict file says
`verified`, lists that job AND carries a nonce equal to the job's own `CI_PIPELINE_ID`; otherwise (for
example a differing tree because the default branch moved after the release merge request merged) it runs
in full. The probe job does not exist on a task-branch merge request, a task branch or a release branch
push pipeline, so these are unchanged, and neither job gains a `needs:`. `java-agent-layers-check` has no
skip line. The file reaches both jobs through GitLab's default artifact dependencies (every earlier stage,
`.pre` included); a hook that gives one of them its own `dependencies:` or `needs:` must include
`java-verified-tree-probe` (`optional: true` under `needs:`), or the job simply runs in full.
`VERIFIED_TREE_FORCE_FULL` (or `FORCE_FULL_TESTS`) set to anything but empty or `0`, as a pipeline
variable, disables the skip and forces a full run.

A job that finishes early publishes nothing of its own. `java-verify` uploads no JaCoCo artifact, no JUnit
report and no coverage number, and `java-qodana` publishes no report (its environment link is dead); they
are in the pipeline the log line names.

A hook that already sets `VERIFIED_TREE_JOBS` keeps its own list: `java-verify` runs in full there until
`java-verify` is added to it.

**Opting a consumer's own heavy job in** (a job not named is never skipped):
1. Name it in `VERIFIED_TREE_JOBS` in the `.java-verified-tree-probe-project` hook's `variables:` block
   (space separated; the value replaces the default, so keep `java-qodana java-verify`). A named job is
   skipped only if it succeeded in the pipeline the probe reads, so it must run there in full.
2. Make this the first line of its `script:`:
   `- if sh .claude/tooling/verified-tree-skip.sh "$CI_JOB_NAME"; then exit 0; fi`
   The script reads the verdict file only (never environment variables) and exits 0 (skip) only on a
   `verified` verdict with a matching nonce, a numeric evidence pipeline and a job named in the probe's
   list; any other case exits 1 inside the `if`, which means "run in full", never an error.
3. Nothing to add for ordering. Only a job with its own `dependencies:` or `needs:` must list
   `java-verified-tree-probe`.

<!-- id: parameterizing-java-dependency-check -->
## Parameterizing `java-dependency-check`

`java-dependency-check` runs OWASP Dependency-Check over the project's Maven dependencies and fails on a
finding of CVSS 7 or higher. It is **opt-in**: every `rules:` case of the job also requires
`$JAVA_DEPENDENCY_CHECK == "true"`, so a consumer that never sets the variable sees no new job on any
pipeline. When opted in it runs on two of the release-checkpoint pipelines of `java-qodana` (the release
branch push and the release tag) and never on a task branch or a merge request.

**Opting in.** Set the variable in the project-owned hook `bootstrap.sh` seeded (same "only when absent"
mechanics as `.java-verify-project`), or as a CI/CD variable of the same name:

```yaml
.java-dependency-check-project:
  variables:
    JAVA_DEPENDENCY_CHECK: "true"
    DEPENDENCY_CHECK_IMAGE: "maven:3.9-eclipse-temurin-17"
```

**Set an NVD API key.** Create a free NVD API key and store it as a masked CI/CD variable named
`NVD_API_KEY` (or any name, then set `DEPENDENCY_CHECK_NVD_KEY_VAR` to that NAME). Without it the first NVD
download takes over an hour and can be rejected with HTTP 429 (both observed), so treat the key as required
in practice for CI. The NVD database is cached after the first download, also on a run that fails the gate.

Required setup: the key variable is masked AND protected, and the `chore/release-v*` branches and `v*` tags
are protected, so both pipelines the job runs on (the release-branch push and the tag push) can read it. The
job does not run on the release merge request's pipeline: GitLab CE does not expose a protected variable to a
merge-request pipeline, so the job could never get the key there and would fail the merge. The release-branch
push pipeline checks the same head instead.

| variable | where | meaning |
|---|---|---|
| `JAVA_DEPENDENCY_CHECK` | hook or CI/CD variable | `"true"` turns the job on; anything else, or unset, means no job |
| `DEPENDENCY_CHECK_IMAGE` | hook or CI/CD variable | **required**: a JDK+Maven image that also has `bash`. The layer ships a placeholder that fails at image resolution, like `QODANA_IMAGE` |
| `NVD_API_KEY` | CI/CD variable (masked) | the NVD API key; see "Set an NVD API key" below. The layer only ever names this variable, never carries a value |
| `DEPENDENCY_CHECK_NVD_KEY_VAR` | hook or CI/CD variable | the NAME of the variable holding the key, when it is not `NVD_API_KEY` |
| `DEPENDENCY_CHECK_SETTINGS` | hook or CI/CD variable | path of a Maven settings file, when the build needs private repositories |
| `DEPENDENCY_CHECK_PLUGIN_VERSION` | hook or CI/CD variable | overrides the plugin version, see "Plugin version" below |

**One command line, in one place.** The Maven invocation is written only in `tooling/dependency-check.sh`;
the CI job calls it and repeats nothing. It passes `-DfailBuildOnCVSS=7` explicitly, so a project that does
**not** inherit `agent-core-parent` still gets a failing gate: the plugin's own default of 11 never fails.
A project that does inherit the parent gets the plugin version from the parent's `dependency-check.version`
property (`maven-parent.md`), or from its own redeclaration of that property.

**Plugin version.** The default is `12.2.2`, deliberately below the newest 13.x line: 13.x rejects every NVD
call made without an API key (observed on 13.0.0), while 12.2.2 works keyless. A project that does not
inherit the parent and declares no `dependency-check.version` gets the same `12.2.2` from the script (and
so from the CI job); Maven never picks the newest release. `DEPENDENCY_CHECK_PLUGIN_VERSION` overrides
either. A consumer that has an NVD API key may redeclare `dependency-check.version` in its own pom (or set
`DEPENDENCY_CHECK_PLUGIN_VERSION`) with a 13.x version.

**Running it locally** is the same check as CI: from the project root, with the key exported in the shell
first (`export NVD_API_KEY=...`, or the variable named by `--nvd-key-var`; the script only warns when it
is missing, and the first keyless download takes over an hour), run
`bash .claude/stack/java/tooling/dependency-check.sh`. It prints `VERDICT: GREEN` or `VERDICT: RED` and
the report path, and exits 0, 1, or 2 (the check did not complete: no verdict). Flags, each with an
environment-variable twin (see the script's header): `--settings`, `--nvd-key-var` (a variable NAME, never
the key), `--data-dir` (the NVD cache, outside the working tree by default), `--report-dir`,
`--plugin-version`; everything after `--` goes to `mvn`. On Windows run it from Git Bash.

**What stays the consumer's.** The suppressions file (`dependency-check-suppressions.xml` at the project
root is the name the parent configures) and any per-module `dependency-check.skip`. The job and the script
never create or edit a suppression: whether a finding is fixed by an upgrade or suppressed is a decision a
person makes. The job keeps the NVD database in `.dependency-check-data/` and the report in
`target/dependency-check-report.*`; add both to the project's `.gitignore`.

<!-- id: what-stays-project-specific -->
## What stays project-specific

Every file above states, in its own opening paragraph, exactly which facts it does NOT carry: which
pom/module a project actually has, which Qodana image and baseline it pins, its exact
release-verification recipe, its own execution-oracle detail beyond the Java/Maven-generic testing
rules. Those facts belong in the consumer's own `.claude/skills/<role>/project_patterns.md` — this
layer is deliberately silent on them. A consumer vendoring this layer still fills in
`project_patterns.md` per role; the auto-read rule only removes the hand-wiring that used to be needed
to connect a role to these files in the first place.

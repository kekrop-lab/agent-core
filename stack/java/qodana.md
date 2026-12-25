# Java Stack — Running Qodana Locally via Docker on Windows

Stack-specific instance of the IDE-inspection gate that fires at the release checkpoint (the release
plan's expensive-tier step). Which Qodana linter image, its baseline, and the known-noise triage list stay
project-specific, in the consumer's own docs — this file carries only the Docker-on-Windows mechanics
that trip up any Java-stack consumer running the same recipe.

## MSYS path-conversion breaks the container mount (Git-Bash / MSYS on Windows)

Running a `docker run ... -v /some/path:...` Qodana invocation from a POSIX shell that is actually
Git-Bash/MSYS on Windows is not safe by default: MSYS silently rewrites what look like POSIX
container-side paths in the command line (e.g. rewriting a `-v /data/cache:...` mount source) before
docker ever sees them. The practical failure mode is nasty: the Qodana linter unpacks its bundled JBR
SDK **into the repository working tree itself**, as a stray directory (Windows drive-letter-shaped, and
containing Linux-only files), and the run itself is corrupted (the resulting SARIF report picks up
self-analysis noise from the linter's own unpacked files, not just the project being scanned).

**Fix:** prefix the docker invocation with `MSYS_NO_PATHCONV=1` so MSYS leaves container-side paths
alone.

**Defense in depth:**
* Always point `--results-dir`/`--cache-dir` (or the equivalent flags for whichever Qodana invocation
  form is used) at a path **outside** the repository working tree, never inside it.
* Run `git status` immediately after any local Qodana run — a stray directory in the working tree is
  the tell that the mount was mis-rewritten even with the env var set correctly.
* A stray drive-letter-shaped directory left by a broken run is typically read-only (it carries Linux
  file permissions) and resists an ordinary recursive delete from a POSIX shell; remove it with a
  native Windows recursive-force delete instead.

## Canonical invocation

Run it with `tooling/qodana-local.sh` (vendored to `.claude/stack/java/tooling/qodana-local.sh`),
which mirrors the CI producer job (`ci/qodana.yml`): the same community image family, the same
`--results-dir`/`--cache-dir`/`--save-report` flags, and fully offline — no `QODANA_TOKEN`, hence no
Qodana Cloud dependency, against a self-hosted GitLab CE the same way the CI job is. It needs bash and
Docker; Git-Bash on Windows is supported.

```sh
QODANA_IMAGE=<the image pinned in your CI configuration>   .claude/stack/java/tooling/qodana-local.sh [--baseline <path>] [--cache-root <dir>] [--maven-settings <file>] [--allow-no-libraries]
```

`QODANA_IMAGE` is required and has no default: it must be the same value your project has pinned in its
own CI configuration (see below). The script prefixes the docker call with `MSYS_NO_PATHCONV=1`, keeps
the cache, results and `/root/.jdks` directories in a per-project directory outside the repository
working tree (by default under `${XDG_CACHE_HOME:-$HOME/.cache}/qodana/`, named after the project so two
projects' local caches never collide on the same machine), and ends by printing one verdict line —
`green`, `red` or `error` — and the path of the browsable report,
`<cache>/<project>/results/report/index.html` (`--save-report` is what makes that file exist at all;
without it Qodana writes only the raw SARIF/inspection XML). The exit status is `0` for green, `1` for
red and `2` for error. The script never edits `qodana.yaml` or a baseline file. It scans a disposable copy of
the working tree (the tracked files plus the untracked non-ignored ones, with their uncommitted edits), never
the live directory, and removes the copy after every run.

The sections below explain what the script does and why, for a consumer who has to reason about a
failure or reproduce the run by hand.

**`-e CI_PROJECT_DIR=/data/project` is not optional** (the script passes it). The CI job the script mirrors runs inside
GitLab CI, where `CI_PROJECT_DIR` is always set; a local `docker run` has no such variable unless it is
passed explicitly. A consumer's own `qodana.yaml` can carry a `bootstrap:` step that reads
`$CI_PROJECT_DIR` — a natural thing to write, since it is the variable the mirrored CI job defines — and
without this flag that variable is empty inside the container. The failure is silent: the bootstrap step
then reads from a path that does not exist, an embedded dependency import never resolves, and the scan
still completes, reporting a pile of phantom findings (measured on
`jetbrains/qodana-jvm-community:2026.2`: ~177, `Maven Model Inspection` plus javadoc-reference noise on
every type pulled from the unresolved dependency) that look exactly like a genuinely dirty tree. Passing
the variable costs one line and is harmless for a consumer whose `qodana.yaml` has no `bootstrap:` step
at all.

**Persist `/root/.jdks` across runs, the same as the cache and results directories (the script mounts it).** The JVM linter
downloads the project's JDK into the container's `/root/.jdks` on first use; without the mount above,
`--rm` discards that download and every run repeats it. Worse, a warm `--cache-dir` from a previous run
can carry a stale SDK path that pointed into a container which no longer exists — measured on
`jetbrains/qodana-jvm-community:2026.2`, that combination makes the run fail to configure the project
while it still writes a SARIF report with an **empty `results` array**. An empty `results` array reads
exactly like a clean scan by inspection alone; mounting `/root/.jdks` is what keeps the SDK path the
cache remembers valid from one run to the next, closing that trap rather than merely working around it
once it fires.

**Read `invocations[].exitCode` in the report before trusting the finding count — every run, local or
CI; the script does it for you before it counts `results`.** It is the one fact that tells a clean run (however many findings) apart from a broken one that
happened to produce zero. The three cases below are scoped to `jetbrains/qodana-jvm-community:2026.2`:
they were measured directly against that image during a dedicated set of runs, not reasoned about
(the observation comes from that filing project's own runs — it is
not a re-measurement performed for this document):

* `0` — analysis completed; the `results` array, however long or short, reflects what was actually
  found.
* `255` — analysis completed and `failThreshold` tripped. This is an ordinary finding-gate result, **not**
  an execution failure — treating it as a crash sends you looking for the wrong problem.
* anything else — the run itself failed before or during analysis; the finding count (including an empty
  `results` array, per the `/root/.jdks` trap above) is meaningless and must not be read as "clean".

**A run whose Maven import left a library unresolved gets the error verdict, never red and never green
(the script and the `java-qodana` job both apply the check).** If the project import cannot resolve a
dependency (a registry or network failure while Qodana's own Maven import runs), every symbol from that
library is unknown to the inspections: the run reports thousands of false `unused` findings, or none at
all, and still ends with `invocations[].exitCode` `0` or `255` in an otherwise normal SARIF. Neither
count says anything about the code. The signal is `projectStructure/Maven.json` in the results
directory, which carries one `"unresolved": <bool>` per library (measured on
`jetbrains/qodana-jvm-community:2026.2`: `false` for every library of a healthy run, `true` for a
library the import could not download, in a run whose SARIF still said exit code `0` and no results).
The same fact appears in prose as `Roots ... of the library 'Maven: ...' ... were not resolved` in
`log/idea.log`; the flag is read instead of the log text because it is structured data. One unresolved
library is enough. The diagnosis line names the number of unresolved libraries and the next step: re-run,
since the cause is outside the code. A run with no readable `Maven.json` is the error verdict too
("cannot confirm dependency resolution"), never a silent pass. `qodana-local.sh --check-results <dir>`
runs the check on a results directory without Docker, and the CI job calls that mode on its results
directory after relocation and publishing, so a degraded report is still published and looked at, but
the job fails.

**An empty library list gets the error verdict too.** When the Maven import fails as a whole,
`Maven.json` holds `"libraries": []`, so there is no unresolved library to count and the findings, or
their absence, say nothing about the code. The script and the job refuse such a run with exit status `2`.
A project that really has no Maven dependency declares it: `--allow-no-libraries`, or
`QODANA_ALLOW_NO_LIBRARIES=true` (in CI, set the variable in the `.java-qodana-project` hook). The flag
wins over the variable; the variable accepts `true`, `false` or nothing. The declaration lifts this
refusal only.

**Supply `/root/.m2/settings.xml` if the import fails as a whole.** Without that file in the container the
embedded Maven import can fail completely (reported on `jetbrains/qodana-jvm-community:2026.2`). A
settings file holding only an empty `<servers>` element is enough:

```xml
<settings>
  <servers/>
</settings>
```

Supply it in one of two ways, not both: pass it with `--maven-settings <file>`, or let the `bootstrap:`
step of your `qodana.yaml` write it. The CI job has no `--maven-settings`, so there use the `bootstrap:`
step.

Set `QODANA_IMAGE` to **the same value your project has pinned in its own `.gitlab-ci.yml`**
(the `.java-qodana-project` hook's `QODANA_IMAGE`, or the project/group CI/CD variable of the same
name — `stack/java/README.md#parameterizing-java-qodana`) — since this layer no
longer pins a default centrally, there is no single tag this document or the script can hardcode
without going stale the same way the old one did. Community edition only, never `:latest`, same as the CI job. The
inspection profile and the known-noise triage list are the consumer's own `qodana.yaml` at the
repository root (`README.md#what-stays-project-specific`) — nothing here or in the CI job hardcodes
either of them. The baseline is different: it is NOT a `qodana.yaml` key (see "How to defer a finding"
below) — pass `--baseline <path>` (or set `QODANA_BASELINE`) to the script, the same way `QODANA_BASELINE`
threads it through the CI job, if you need to reproduce a deferral locally. A consumer's private registry
or mirror settings reach the bootstrap step through `--maven-settings <file>` (`QODANA_MAVEN_SETTINGS`),
mounted read-only; the file stays the consumer's own and is never vendored.

## Release-Hardening Loop and the Deferral Mechanism

The release branch is long-lived while hardening — bug-fix Tasks branch from it and target it (not the
default branch), its pipeline re-runs on every such merge, and findings are triaged on the release run
itself (the release plan's expensive-tier step). The expensive tier runs on three pipelines by design:

1. **Release branch push** — fires the moment the branch is cut, before a release MR exists, giving you
   time to absorb initial findings before opening it.
2. **Release MR pipeline** — gates the merge to the default branch. A red result blocks the merge.
3. **Release tag pipeline** — where publish/deploy runs. A red result blocks publishing via the
   publish/deploy job's `needs:` dependency. On a tree identical to the release MR head's, whose own
   pipeline ran `java-qodana` green, this run finishes at once and names that pipeline instead of
   scanning again; it scans in full whenever the trees differ (see "Verified-tree probe" in
   `stack/java/README.md`). The skipped job publishes no report of its own, so its environment link
   is dead: the report is the one of the pipeline it names.

(See `build-gates.md` for the operational consequence of case 3 and the branch-pipeline dependency that
determines whether case 1 runs in your pipeline.)

**How to defer a finding:** a Qodana finding that cannot be fixed in the current release is **not**
merged past by overriding the red gate. Instead:

1. File a `kind::bug` Task (workflow.md#creating-work-items's existing path for findings discovered outside an active
   Task run) — assign it a milestone for a future release or leave it unscheduled for triage.
2. Record that finding in a baseline via the `QODANA_BASELINE` CI variable that `ci/qodana.yml`'s
   `java-qodana` job threads to `qodana scan`'s own `--baseline <path>` CLI flag — set it (through the
   `.java-qodana-project` hook's `variables:` block, or a project/group CI/CD variable of the same
   name) to a path to a stored SARIF/inspection snapshot; findings already in it do not fail the gate.
   This is the formal deferral mechanism — file a work item and point `QODANA_BASELINE` at the
   snapshot recording the reason, never "merge it anyway". Left unset (the default), the flag is
   omitted entirely and nothing changes for a consumer with no baseline.

**This is NOT `qodana.yaml`'s own `baseline:` key.** That key does not exist and is rejected at
config load: measured against `jetbrains/qodana-jvm-community:2026.2` — the pinned image family this
layer supports — setting `baseline:` in `qodana.yaml` fails the run before a single inspection runs,
with `Unexpected keys in qodana.yaml: [baseline]` — measured, not inferred from the schema
An earlier version of this
document told a consumer to record deferrals there; that guidance was wrong and is now withdrawn. **If your
`qodana.yaml` still carries a `baseline:` key, remove it** — it does nothing but break the very next
run at config load — and switch to `QODANA_BASELINE` above instead.

When the deferred Task closes in a later release, remove it from the baseline (or `Qodana` will keep
quiet about it forever). The baseline is load-bearing now, not optional — workflow.md#release-and-versioning's
release-branch hardening exists exactly so a consumer can say "this finding will be fixed, but not
today", records it, and the release still closes without dangling red-gate overrides.

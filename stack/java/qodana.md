# Java Stack — Running Qodana Locally via Docker on Windows

Stack-specific instance of the IDE-inspection gate that fires at the release checkpoint (workflow.md
§12 step 5). Which Qodana linter image, its baseline, and the known-noise triage list stay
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

Mirrors the CI producer job (`ci/qodana.yml`): the same community image family, the same
`--results-dir`/`--cache-dir`/`--save-report` flags, and fully offline — no `QODANA_TOKEN`, hence no
Qodana Cloud dependency, against a self-hosted GitLab CE the same way the CI job is.

```sh
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$(pwd):/data/project" \
  -v "$HOME/.cache/qodana/<project-slug>/cache:/data/cache" \
  -v "$HOME/.cache/qodana/<project-slug>/results:/data/results" \
  jetbrains/qodana-jvm-community:<tag> \
  --results-dir /data/results \
  --cache-dir /data/cache \
  --save-report
```

Substitute `<project-slug>` with a name unique to the repository being scanned, so two projects' local
caches never collide on the same machine — both mount sources sit outside the repository working tree,
per the defense-in-depth rule above. Once the run finishes, open
`$HOME/.cache/qodana/<project-slug>/results/report/index.html` in a browser — `--save-report` is what
makes that file exist at all; without it Qodana writes only the raw SARIF/inspection XML, no browsable
HTML report.

Substitute `<tag>` with **the same value your project has pinned in its own `.gitlab-ci.yml`**
(the `.java-qodana-project` hook's `QODANA_IMAGE`, or the project/group CI/CD variable of the same
name — `stack/java/README.md`, "Parameterizing `java-qodana`") — since this layer no
longer pins a default centrally, there is no single tag this document can hardcode without going
stale the same way the old one did. Community edition only, never `:latest`, same as the CI job. The
inspection profile, the baseline and the known-noise triage list are the consumer's own `qodana.yaml` at
the repository root (`README.md`, "What stays project-specific") — nothing here or in the CI job
hardcodes any of them.

## Release-Hardening Loop and the Deferral Mechanism

The release branch is long-lived while hardening — bug-fix Tasks branch from it and target it (not the
default branch), its pipeline re-runs on every such merge, and findings are triaged on the release run
itself (workflow.md §12 step 5). The expensive tier runs on three pipelines by design:

1. **Release branch push** — fires the moment the branch is cut, before a release MR exists, giving you
   time to absorb initial findings before opening it.
2. **Release MR pipeline** — gates the merge to the default branch. A red result blocks the merge.
3. **Release tag pipeline** — where publish/deploy runs. A red result blocks publishing via the
   publish/deploy job's `needs:` dependency.

(See `build-gates.md` for the operational consequence of case 3 and the branch-pipeline dependency that
determines whether case 1 runs in your pipeline.)

**How to defer a finding:** a Qodana finding that cannot be fixed in the current release is **not**
merged past by overriding the red gate. Instead:

1. File a `kind::bug` Task (workflow.md §7's existing path for findings discovered outside an active
   Task run) — assign it a milestone for a future release or leave it unscheduled for triage.
2. Record that finding in your `qodana.yaml`'s `baseline:` key (Qodana's own baseline configuration
   — no CLI flag, no second channel, discovered the same way Qodana discovers the profile and the
   known-noise list). The baseline is a SARIF snapshot (or inspection XML, depending on the tool) that
   Qodana compares against; findings already in it do not fail the gate. This is the formal deferral
   mechanism — files a work item and documents the reason in the baseline, never "merge it anyway".

When the deferred Task closes in a later release, remove it from the baseline (or `Qodana` will keep
quiet about it forever). The baseline is load-bearing now, not optional — workflow.md §12's
release-branch hardening exists exactly so a consumer can say "this finding will be fixed, but not
today", records it, and the release still closes without dangling red-gate overrides.

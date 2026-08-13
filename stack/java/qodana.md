# Java Stack — Running Qodana Locally via Docker on Windows

Stack-specific instance of the IDE-inspection gate the `devops`/Architect role wires in at merge/freeze
checkpoints (manifesto.md, commit & push discipline). Which Qodana linter image, its baseline, and the
known-noise triage list stay project-specific, in the consumer's own docs — this file carries only the
Docker-on-Windows mechanics that trip up any Java-stack consumer running the same recipe.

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

Mirrors the CI producer job (`ci/qodana.yml`, Task #136): the same community image family, the same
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
name — `stack/java/README.md`, "Parameterizing `java-qodana`") — since Task #152, this layer no
longer pins a default centrally, so there is no single tag this document can hardcode without going
stale the same way the old one did. Community edition only, never `:latest`, same as the CI job. The
inspection profile, the baseline and the known-noise triage list are the consumer's own `qodana.yaml` at
the repository root (`README.md`, "What stays project-specific") — nothing here or in the CI job
hardcodes any of them.

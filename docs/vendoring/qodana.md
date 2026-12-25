### VEN-QOD-1 — The Java stack's Qodana document carries the Docker-on-Windows mechanics, not project choices
- **kind:** info
- **depends:** VEN-QOD-4

`stack/java/qodana.md` is the stack-specific instance of the IDE-inspection gate fired at the release checkpoint. The linter image, its baseline and the known-noise triage list stay project-specific in the consumer's docs; the document carries only the mechanics that trip up any Java-stack consumer and points to the local-run script `stack/java/tooling/qodana-local.sh` (VEN-QOD-4) that applies them, such as prefixing the docker call with `MSYS_NO_PATHCONV=1` under Git-Bash and keeping results and cache directories outside the working tree.

### VEN-QOD-2 — A qodana.yaml baseline key is rejected at config load and is not a place to record deferrals
- **kind:** info

On `jetbrains/qodana-jvm-community:2026.2`, a `baseline:` key in `qodana.yaml` fails the run before any inspection with `Unexpected keys in qodana.yaml: [baseline]`. Deferrals are therefore never recorded under that key.

### VEN-QOD-3 — The exit-code triage of the Qodana document reports one consumer's recorded observation
- **kind:** info

The three `invocations[].exitCode` cases (`0`, `255`, anything else) in `stack/java/qodana.md` come from runs of a consumer Java project on `jetbrains/qodana-jvm-community:2026.2`, measured there directly. The document reports that observation as is; it is not a re-measurement made for this repository.

### VEN-QOD-4 — `stack/java/tooling/qodana-local.sh` runs the Qodana gate locally with the same `qodana scan` invocation as the `java-qodana` CI job
- **kind:** req

A consumer-side bash script (Git Bash on Windows supported, Docker required) that replaces a hand-copied `docker run` recipe. It passes the CI job's `qodana scan` arguments unchanged, and adds `--baseline <path>` exactly when `QODANA_BASELINE` is set and non-empty, as the CI job does. A baseline path resolves against the real project directory and is mapped into the analysed copy; a baseline file that git ignores is not in that copy and is refused with exit status 2 and a message naming it. It also sets `CI_PROJECT_DIR` inside the container, because a consumer's `qodana.yaml` bootstrap step may read it, and prefixes the docker call with `MSYS_NO_PATHCONV=1` under Git Bash.
Registry and settings-file inputs are flags or environment variables of the consumer; none is hardcoded in the script.
The `/data/cache` mount is a new empty directory per run, outside the working tree, removed after every run whatever its outcome and never reused; no option keeps it.

### VEN-QOD-5 — `qodana-local.sh` requires `QODANA_IMAGE` and has no default image
- **kind:** req
- **depends:** VEN-QOD-4

With `QODANA_IMAGE` unset or empty the script exits non-zero before any docker call and names the missing variable. The image is the consumer's own pin, the same value as in its CI configuration; the script never falls back to a tag or `:latest`.

### VEN-QOD-6 — `qodana-local.sh` keeps results and JDK directories outside the working tree and prints the verdict and the report path
- **kind:** req
- **depends:** VEN-QOD-4

The results and `/root/.jdks` mounts live under a per-project directory outside the repository (by default under the user's home cache directory); the JDK directory persists across runs. The scanned directory is a disposable copy outside the working tree, holding exactly the files `git ls-files --cached --others --exclude-standard` lists, with their working-tree content, so uncommitted edits are analysed and ignored files are not; a tracked file deleted in the working tree is skipped. The working tree is never mounted or written, and the copy is removed after every run, whatever its outcome. The results location is keyed on the real project directory, not on the copy; a directory that is not a git working tree is refused with exit status 2. The script saves the HTML report and ends by printing one verdict line (green, red or error) and the path of the report.
The exit status follows the verdict: zero for green, non-zero for red and for error, with red and error distinguishable.

### VEN-QOD-7 — `qodana-local.sh` reads SARIF `invocations[].exitCode` before it trusts a finding count
- **kind:** req
- **depends:** VEN-QOD-6, VEN-QOD-3

The script reads the exit code of every invocation in the SARIF report before it counts `results`. Exit code `0` means the count is trusted, unless the dependency-resolution check refuses it first, so no results is green and any result is red; `255` is the failure-threshold gate result, so it is red and never an execution error. Any other exit code, and a missing, unreadable or invocation-less SARIF report, is an error verdict naming the exit code; an empty `results` array is then never reported as clean.
The SARIF-reading step is separable from the docker run, so it can be exercised on a SARIF file alone.

### VEN-QOD-8 — `qodana-local.sh` never edits `qodana.yaml` or a baseline file
- **kind:** req
- **depends:** VEN-QOD-4

The script reads the consumer's `qodana.yaml` and baseline and writes neither; a deferral is recorded only by the consumer, outside the script.

### VEN-QOD-9 — When `docker run` leaves no SARIF report, `qodana-local.sh` reads the stopped container's state from Docker and prints one diagnosis
- **kind:** req
- **depends:** VEN-QOD-7

The script does not run the container with `--rm`: it gives the container a name, and removes it itself on every exit path. When `docker run` leaves no SARIF report, it reads the stopped container's state from Docker before removing it, and prints one diagnosis with its next step. The exit code stays 2 in every case. A run that produces a SARIF report prints no diagnosis.
The script states only what Docker reported, never a guess.

### VEN-QOD-10 — The diagnosis of `qodana-local.sh` names the memory ceiling, an external kill, or an undetermined cause, each with its own next step
- **kind:** req
- **depends:** VEN-QOD-9

When Docker reports an OOM kill, the diagnosis names the container's memory ceiling; the next step is to raise the Docker/VM memory limit, because retrying unchanged fails again. The diagnosis names an external kill only when it is directly observed: the `docker run` client itself ended with its own exit status above 128 (terminated by a signal) while Docker records no OOM kill; the next step is to free host memory and retry.
A container exit status above 128 with no OOM kill recorded does not show who sent the signal, so it is not an external kill. That case, every other case, and an unreadable container state get the diagnosis that the cause could not be determined, with the raw statuses and both next steps.

### VEN-QOD-11 — `qodana-local.sh` refuses the verdict when the run's Maven project import left a library unresolved
- **kind:** req
- **depends:** VEN-QOD-7, VEN-QOD-6

A Qodana run whose project import left one or more Maven libraries unresolved evidences nothing about the code: its findings and equally its absence of findings are not trustworthy. Whenever a SARIF report exists, the script checks dependency resolution before it trusts the finding count of VEN-QOD-7, and one unresolved library is enough to refuse. The verdict is then error, exit status 2, never red and never green, even when the SARIF says exit code `0` with no results.
The script prints one diagnosis line naming the cause (dependency resolution incomplete), the number of unresolved libraries and the next step (re-run; the cause is outside the code).
The 0 green, 1 red and 2 error contract of VEN-QOD-6 and VEN-QOD-7 is otherwise unchanged, and a run that lists at least one library, every one resolved, gets the verdicts of VEN-QOD-7.

### VEN-QOD-12 — When the signal source of the dependency-resolution check is missing or unreadable, `qodana-local.sh` gives the error verdict
- **kind:** req
- **depends:** VEN-QOD-11

On a run that produced a SARIF report, a missing or unreadable signal source of the check of VEN-QOD-11 is itself the error verdict, exit status 2. The script prints its own message that dependency resolution cannot be confirmed. Such a run is never passed silently as green or reported as red.

### VEN-QOD-13 — The `java-qodana` CI job fails on a run with an unresolved Maven library by running the same check as `qodana-local.sh`
- **kind:** req
- **depends:** VEN-QOD-11, VEN-QOD-12, VEN-QOD-16, VEN-QOD-17, VEN-DEPCHK-6

The `java-qodana` job of `stack/java/ci/qodana.yml` runs the checks of VEN-QOD-11, VEN-QOD-12 and VEN-QOD-16 by calling the vendored script under `stack/java/tooling/`, and does not repeat them in its own script, so the CI run and a local run cannot drift apart (the precedent is VEN-DEPCHK-6). On a run that those facts refuse, the job fails with the same diagnosis instead of passing on the raw exit status of `qodana`.
The report is still relocated and published as for any run: a degraded report is still worth looking at. A consumer makes the declaration of VEN-QOD-17 for the job with its variable, set in the `.java-qodana-project` hook. An ordinary run, one that lists at least one library, every one resolved, ends with the raw `qodana` status.

### VEN-QOD-14 — `qodana-local.sh` passes a consumer's env file to the container as `docker run --env-file <absolute path>`, and never touches its values
- **kind:** req
- **depends:** VEN-QOD-4

The script accepts `--env-file <path>`, or the environment variable `QODANA_ENV_FILE` (the flag wins, as for every other input). Registry credentials and the registry host are supplied this way: the host is one more variable in the same file, and the script has no separate registry-host flag.
When given, the file is passed to `docker run` as `--env-file <absolute path>`; a relative path is resolved to an absolute one first, as for `--maven-settings`, and the docker call keeps the `MSYS_NO_PATHCONV=1` prefix under Git Bash. The script never reads, echoes or logs a value from the file and never puts one on the docker command line: only the path appears there, and none of the script's output carries a value from the file.
A missing or unreadable file is refused before any docker call, with exit status 2 and a message naming the path. Without the option the docker command line is unchanged.

### VEN-QOD-15 — A consumer whose `qodana.yaml` bootstrap writes `/root/.m2/settings.xml` itself does not pass `--maven-settings`
- **kind:** info
- **depends:** VEN-QOD-4, VEN-QOD-14

`--maven-settings` mounts the given file read-only at `/root/.m2/settings.xml`, so a `bootstrap:` step of the consumer's `qodana.yaml` that writes that same path collides with the mount. The supported shape for such a consumer is to omit `--maven-settings` and let its bootstrap write the file, taking registry credentials and host from the variables of the env file of VEN-QOD-14. The mount stays for a consumer whose settings file is ready-made and whose bootstrap does not write that path.

### VEN-QOD-16 — `qodana-local.sh` refuses the verdict when the project model lists no library
- **kind:** req
- **depends:** VEN-QOD-7, VEN-QOD-11, VEN-QOD-12, VEN-QOD-17

On a run that produced a SARIF report, a signal source of VEN-QOD-11 whose `libraries` list holds no entry, however the JSON is laid out, is the error verdict, exit status 2, whatever the SARIF says: never red and never green. Only the declaration of VEN-QOD-17 lifts this refusal. The script prints this one diagnosis line, and no verdict line of VEN-QOD-7:
`qodana-local: error (cannot confirm dependency resolution: the project model lists no library, so the Maven import probably failed as a whole. Next step: check the import, for example whether the container has /root/.m2/settings.xml; a project with no Maven dependency passes --allow-no-libraries or sets QODANA_ALLOW_NO_LIBRARIES=true)`

### VEN-QOD-17 — A project with no Maven dependency declares it with `--allow-no-libraries` or `QODANA_ALLOW_NO_LIBRARIES=true`
- **kind:** req
- **depends:** VEN-QOD-7, VEN-QOD-11, VEN-QOD-12, VEN-QOD-16

The declaration is off by default and works in the full run and in `--check-results` mode. It is the flag `--allow-no-libraries`, which takes no value, or the variable `QODANA_ALLOW_NO_LIBRARIES`; the flag wins, and with it given the variable is not read. The variable accepts `true` (declared), `false`, and empty or unset (both not declared). Any other value, `1` and `TRUE` included, is refused with exit status 2, before any docker call, with a message naming the variable.
The declaration lifts only the refusal of VEN-QOD-16: an empty list then gets the verdict of VEN-QOD-7. An unresolved library (VEN-QOD-11), and a missing or unreadable signal source or one with no `libraries` key (VEN-QOD-12), are refused as without it. The script does not look for a `pom.xml`.

### VEN-QOD-18 — Without `/root/.m2/settings.xml` in the container the embedded Maven import can fail as a whole
- **kind:** info
- **depends:** VEN-QOD-15, VEN-QOD-16

A reported observation on `jetbrains/qodana-jvm-community:2026.2`, not re-measured for this repository: with no `/root/.m2/settings.xml` in the container, the embedded import can fail as a whole, which gives the empty library list of VEN-QOD-16. A settings file holding only an empty `<servers>` element is enough. It is supplied by `--maven-settings`, or written by the `bootstrap:` step of `qodana.yaml`, never both (VEN-QOD-15).

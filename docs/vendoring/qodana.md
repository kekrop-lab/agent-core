### VEN-QOD-1 — The Java stack's Qodana document carries the Docker-on-Windows mechanics, not project choices
- **kind:** info
- **depends:** VEN-QOD-4

`stack/java/qodana.md` is the stack-specific instance of the IDE-inspection gate fired at the release checkpoint. The linter image, its baseline and the known-noise triage list stay project-specific in the consumer's docs; the document carries only the mechanics that trip up any Java-stack consumer and points to the local-run script `stack/java/tooling/qodana-local.sh` (VEN-QOD-4) that applies them, such as prefixing the docker call with `MSYS_NO_PATHCONV=1` under Git-Bash and keeping results and cache directories outside the working tree.

### VEN-QOD-2 — A qodana.yaml baseline key is rejected at config load and is not a place to record deferrals
- **kind:** info

On `jetbrains/qodana-jvm-community:2026.2`, a `baseline:` key in `qodana.yaml` fails the run before any inspection with `Unexpected keys in qodana.yaml: [baseline]`. Deferrals are therefore never recorded under that key.

### VEN-QOD-3 — The exit-code triage of the Qodana document reports one consumer's recorded observation
- **kind:** info

The three `invocations[].exitCode` cases (`0`, `255`, anything else) in `stack/java/qodana.md` come from runs of the consumer project `kekrop-lab/dnd-helper/back/core` on `jetbrains/qodana-jvm-community:2026.2`, measured there directly. The document reports that observation as is; it is not a re-measurement made for this repository.

### VEN-QOD-4 — `stack/java/tooling/qodana-local.sh` runs the Qodana gate locally with the same `qodana scan` invocation as the `java-qodana` CI job
- **kind:** req

A consumer-side bash script (Git Bash on Windows supported, Docker required) that replaces a hand-copied `docker run` recipe. It passes the CI job's `qodana scan` arguments unchanged, and adds `--baseline <path>` exactly when `QODANA_BASELINE` is set and non-empty, as the CI job does. It also sets `CI_PROJECT_DIR` inside the container, because a consumer's `qodana.yaml` bootstrap step may read it, and prefixes the docker call with `MSYS_NO_PATHCONV=1` under Git Bash.
Registry and settings-file inputs are flags or environment variables of the consumer; none is hardcoded in the script.

### VEN-QOD-5 — `qodana-local.sh` requires `QODANA_IMAGE` and has no default image
- **kind:** req
- **depends:** VEN-QOD-4

With `QODANA_IMAGE` unset or empty the script exits non-zero before any docker call and names the missing variable. The image is the consumer's own pin, the same value as in its CI configuration; the script never falls back to a tag or `:latest`.

### VEN-QOD-6 — `qodana-local.sh` keeps cache, results and JDK directories outside the working tree and prints the verdict and the report path
- **kind:** req
- **depends:** VEN-QOD-4

The cache, results and `/root/.jdks` mounts live under a per-project directory outside the repository (by default under the user's home cache directory). The one directory a run still leaves in the working tree is the `.idea/` directory that Qodana itself creates in the scanned project directory. The script saves the HTML report and ends by printing one verdict line (green, red or error) and the path of the report.
The exit status follows the verdict: zero for green, non-zero for red and for error, with red and error distinguishable.

### VEN-QOD-7 — `qodana-local.sh` reads SARIF `invocations[].exitCode` before it trusts a finding count
- **kind:** req
- **depends:** VEN-QOD-6, VEN-QOD-3

The script reads the exit code of every invocation in the SARIF report before it counts `results`. Exit code `0` means the count is trusted, so no results is green and any result is red; `255` is the failure-threshold gate result, so it is red and never an execution error. Any other exit code, and a missing, unreadable or invocation-less SARIF report, is an error verdict naming the exit code; an empty `results` array is then never reported as clean.
The SARIF-reading step is separable from the docker run, so it can be exercised on a SARIF file alone.

### VEN-QOD-8 — `qodana-local.sh` never edits `qodana.yaml` or a baseline file
- **kind:** req
- **depends:** VEN-QOD-4

The script reads the consumer's `qodana.yaml` and baseline and writes neither; a deferral is recorded only by the consumer, outside the script.

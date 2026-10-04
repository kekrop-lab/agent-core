### VEN-QOD-1 — The Java stack's Qodana document carries the Docker-on-Windows mechanics, not project choices
- **kind:** info

`stack/java/qodana.md` is the stack-specific instance of the IDE-inspection gate fired at the release checkpoint. The linter image, its baseline and the known-noise triage list stay project-specific in the consumer's docs; the document carries only the mechanics that trip up any Java-stack consumer, such as prefixing the docker call with `MSYS_NO_PATHCONV=1` under Git-Bash and keeping results and cache directories outside the working tree.

### VEN-QOD-2 — A qodana.yaml baseline key is rejected at config load and is not a place to record deferrals
- **kind:** info

On `jetbrains/qodana-jvm-community:2026.2`, a `baseline:` key in `qodana.yaml` fails the run before any inspection with `Unexpected keys in qodana.yaml: [baseline]`. An earlier version of `stack/java/qodana.md` told consumers to record deferrals under that key; that guidance was wrong and was withdrawn.

### VEN-QOD-3 — The exit-code triage of the Qodana document reports one consumer's recorded observation
- **kind:** info

The three `invocations[].exitCode` cases (`0`, `255`, anything else) in `stack/java/qodana.md` come from runs of the consumer project `kekrop-lab/dnd-helper/back/core` on `jetbrains/qodana-jvm-community:2026.2`, measured there directly. The document reports that observation as is; it is not a re-measurement made for this repository.

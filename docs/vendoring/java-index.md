### VEN-JIDX-1 — In `stack/java/index.md`, `agent-layer.md` is on-demand for `devops` and `architect`, and `agent-layers.md` stays always
- **kind:** req

`stack/java/index.md` has a row for `devops` and a row for `architect` naming `agent-layer.md`, each with `when` = `on-demand: the Task concerns publishing this project's own agent layer, or changes its build or publish job`. The rows for `agent-layers.md` (the consumer side) stay `always`.

### VEN-JIDX-2 — In `stack/java/index.md`, each `ci/*.yml` file has a `devops` row that is on-demand before changing `.gitlab-ci.yml` or its own job
- **kind:** req
- **depends:** VEN-JIDX-3

The five files `ci/java-verify.yml`, `ci/qodana.yml`, `ci/verified-tree-probe.yml`, `ci/agent-layers-sync.yml` and `ci/dependency-check.yml` each have a `devops` row with `when` = `on-demand: before changing .gitlab-ci.yml or the <job> job`, where `<job>` is the job of that file (VEN-JIDX-3). The files themselves are unchanged.

### VEN-JIDX-3 — Each `ci/*.yml` row of `stack/java/index.md` names the file's job and a one-line purpose
- **kind:** req

The row names the job and a one-line purpose taken from the file's own header, so a `devops` adding a job sees which jobs already exist. The jobs are: `java-verify` (the `mvn verify` gate), `java-qodana`, `java-verified-tree-probe`, `java-agent-layers-check` and `java-dependency-check`.

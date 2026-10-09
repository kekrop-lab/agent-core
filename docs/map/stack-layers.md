### MAP-STK-1 — Every stack layer directory contains index.md and README.md
- **kind:** req
- **depends:** VEN-SEAM-5

Each `stack/<name>/` has both `index.md` (the machine-facing routing table) and `README.md` (the human-facing description), whatever else the layer holds (VEN-SEAM-5).

### MAP-STK-7 — A stack layer directory holds index.md, README.md, topic files and optional ci/, tooling/ and templates/ directories
- **kind:** info
- **depends:** MAP-STK-1, VEN-SEAM-5, VEN-SEAM-9, VEN-BOOT-4

`stack/<name>/` has `index.md` and `README.md` (MAP-STK-1), the topic `.md` files the index names, and optionally `ci/<job>.yml`, `tooling/` and `templates/`. The layers are `java`, `docs` and `modules`. What the index and README are: VEN-SEAM-5; the CI fragments: VEN-SEAM-9; layer selection: VEN-BOOT-4.

### MAP-STK-2 — The java layer's role files are testing.md, build-gates.md, devops.md and tech-writer.md
- **kind:** info

`testing.md` is the testing and execution contract for Maven and JUnit projects, read by qa, coder and reviewer. `build-gates.md` is the Maven build-gate and version single-sourcing template, read by devops and architect. `devops.md` is the build-tool and file-ownership specifics of the devops role. `tech-writer.md` is the doc-comment format and contract vocabulary of the tech-writer role.
Each states only what is generic to Java and Maven; a project's own facts stay in its `project_patterns.md`. The routing is `stack/java/index.md`.

### MAP-STK-3 — The java layer's publishing documents are maven-parent.md, agent-layer.md, agent-layers.md and qodana.md, with agent-layer-assembly.xml as the producer's descriptor
- **kind:** info
- **depends:** VEN-QOD-1, VEN-STK-3, VEN-STK-5

`maven-parent.md` is the consumer-side contract for taking the published parent POM (`pom.xml` at the root, MAP-LAY-4) as `<parent>`. `agent-layer.md` is the producer side of shipping a library's own agent rules as a separate `agent-layer` zip artifact, and `agent-layers.md` the consumer side that syncs such zips into `.claude/stack/<artifactId>/` (VEN-STK-3, VEN-STK-5). `stack/java/agent-layer-assembly.xml` is the assembly descriptor a producer references by path, never copies.
`qodana.md` carries the Docker-on-Windows mechanics of the release-checkpoint inspection (VEN-QOD-1). `maven-parent.md` and `agent-layer.md` are read by devops and architect, `agent-layers.md` by coder and devops, `qodana.md` by devops and architect on demand at the release checkpoint.

### MAP-STK-4 — The java layer ships three CI fragments and two scripts
- **kind:** info
- **depends:** TOOL-CIFRAG-2, VEN-STK-3, VEN-STK-4, VEN-STK-6

`ci/java-verify.yml` defines job `java-verify`, the cheap gate that runs `mvn verify` so integration tests are included. `ci/qodana.yml` defines `java-qodana`, the expensive IDE-inspection tier that fires at the release checkpoint, not on a task branch. `ci/agent-layers-sync.yml` defines `java-agent-layers-check`, which runs `agent-layers-sync.sh --check` (VEN-STK-6).
`tooling/agent-layers-sync.sh` syncs third-party agent-layer zips and `tooling/AgentLayerCheck.java` validates one layer directory (VEN-STK-3, VEN-STK-4). Fragments are namespaced `java-` (TOOL-CIFRAG-2).

### MAP-STK-5 — The docs layer is the fact contract docs-facts.md plus its checker, hook, blocking CI job and config template
- **kind:** info
- **depends:** VEN-SEED-2, VEN-STK-1, VEN-STK-2

`stack/docs/docs-facts.md` is the contract for fact files that the checker and every author follow, read on demand by tech-writer, reviewer, architect and coder as `stack/docs/index.md` routes. `README.md` describes the layer for the person deciding to select it.
`tooling/docs-facts.cjs` is the checker CLI (VEN-STK-1), `tooling/hooks/docs-facts-impact.cjs` the post-edit impact hook (VEN-STK-2), `ci/docs-facts.yml` the blocking job `docs-facts-check`, and `templates/docs-facts.json` the seed of the project's `.claude/docs-facts.json` (VEN-SEED-2).

### MAP-STK-6 — The modules layer is one rule file per role group plus the freeze procedure and the overrides template
- **kind:** info
- **depends:** VEN-MOD-2, VEN-MOD-3, VEN-MOD-4, VEN-MOD-9, VEN-MOD-10

`stack/modules/architect.md`, `coder.md` and `review-closure.md` (read by reviewer and qa) carry the module-lifecycle rules, each rule keeping its section number (VEN-MOD-2). `freeze.md` is the freeze procedure, read on demand when a freeze is proposed or run (VEN-MOD-9, VEN-MOD-10).
`templates/module-lifecycle_overrides.md` is the skeleton seeded once to the project-owned `.claude/module-lifecycle_overrides.md` (VEN-MOD-3, VEN-MOD-4); `README.md` describes the layer for the person deciding to select it. This repository does not select the layer.

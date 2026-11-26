<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# Java Stack — Role Index

| role | file | when |
|---|---|---|
| qa | testing.md | always |
| coder | testing.md | always |
| reviewer | testing.md | always |
| devops | build-gates.md | always |
| architect | build-gates.md | always |
| devops | maven-parent.md | always |
| architect | maven-parent.md | always |
| devops | agent-layer.md | on-demand: the Task concerns publishing this project's own agent layer, or changes its build or publish job |
| architect | agent-layer.md | on-demand: the Task concerns publishing this project's own agent layer, or changes its build or publish job |
| devops | ci/java-verify.yml | on-demand: before changing .gitlab-ci.yml or the java-verify job (the mvn verify gate, failsafe integration tests included) |
| devops | ci/qodana.yml | on-demand: before changing .gitlab-ci.yml or the java-qodana job (Qodana IDE-inspection producer, the expensive tier at the release checkpoint) |
| devops | ci/verified-tree-probe.yml | on-demand: before changing .gitlab-ci.yml or the java-verified-tree-probe job (probes whether a release tag or release MR tree is already verified and publishes a verdict file, verified or not-verified; never fails the pipeline) |
| devops | qodana.md | on-demand: at the release checkpoint |
| architect | qodana.md | on-demand: at the release checkpoint |
| devops | devops.md | always |
| tech-writer | tech-writer.md | always |
| coder | agent-layers.md | always |
| devops | agent-layers.md | always |
| devops | ci/agent-layers-sync.yml | on-demand: before changing .gitlab-ci.yml or the java-agent-layers-check job (drift check of the consumer-side agent-layer sync) |
| devops | ci/dependency-check.yml | on-demand: before changing .gitlab-ci.yml or the java-dependency-check job (opt-in OWASP Dependency-Check, fails on CVSS 7 or higher) |

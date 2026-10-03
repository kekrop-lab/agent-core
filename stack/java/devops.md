# Java Stack — DevOps Role Specifics (Build Tool & Responsibility Isolation)

Stack-specific instance of the `devops` role's build-tool facts and file-ownership boundary
(`core/skills/devops/SKILL.md#scope`, which stays stack-neutral). The `devops` role reaches
this file through this layer's `index.md` (see `README.md` here); project-specific detail (which build
tool this particular reactor uses, its exact module layout) stays in the consumer's own
`project_patterns.md` — this file carries only the Java-stack-generic facts.

## Build tool

* **Maven or Gradle** is the build tool for a Java-stack project. Which one, and the exact
  reactor/module layout, is recorded in the consumer's own `devops/project_patterns.md` — this file
  does not pick one for you.
* Maven's build-configuration file is the **`pom.xml`** (root and, in a multi-module reactor, per
  module); Gradle's is **`build.gradle`** (or `build.gradle.kts`) plus `settings.gradle`.

## Responsibility isolation (DevOps role, `devops/SKILL.md#scope`)

* The application's business-logic source files on a Java-stack project are its **`.java`** (and, if
  the project also uses Kotlin on the JVM, **`.kt`**) files — these remain off-limits to the DevOps
  role exactly as `devops/SKILL.md#scope` states generically.
* The DevOps role's infrastructure/configuration surface on a Java-stack project is EXCLUSIVELY:
  `pom.xml` / `build.gradle` (+ `build.gradle.kts`, `settings.gradle`), `Dockerfile`, the project's CI
  pipeline definitions (this GitLab-based toolchain's `.gitlab-ci.yml` — NOT `.github/workflows/*.yml`,
  which is a GitHub Actions fact that does not apply here), `.sh` scripts, systemd units, and server
  configurations.

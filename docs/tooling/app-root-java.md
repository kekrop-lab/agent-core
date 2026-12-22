### TOOL-ROOT-20 — A Java layer script that needs the application root reads it from the `# app-root:` line of `.claude/instructions.yml`, with `sh`-level tools and no node
- **kind:** req
- **depends:** TOOL-ROOT-13, TOOL-ROOT-14, TOOL-ROOT-15

The scripts `agent-layers-sync.sh` and `dependency-check.sh` take the value from the first `# app-root: <value>` line of the manifest, tolerating CRLF; an absent file or an absent line means the repository root. The sync script reads the file its `--manifest` names; `dependency-check.sh` reads `.claude/instructions.yml` in the current directory, which is where the jobs run.
The value comes from the manifest and not from the CI block or from `tooling/project-layout.cjs`, because a Java image (`JAVA_VERIFY_IMAGE`, `DEPENDENCY_CHECK_IMAGE`) is chosen by the project and need not hold node. The manifest is read the same way in a job and on a developer machine, and the drift guard keeps it in agreement with the layout file.
A script started in a directory that has no such manifest behaves as for the repository root.

### TOOL-ROOT-21 — A script refuses a recorded value outside the form of TOOL-ROOT-4, with its own error exit status and a message naming the manifest line
- **kind:** req
- **depends:** TOOL-ROOT-4, TOOL-ROOT-20

A `# app-root:` line whose value is empty, is `.`, or is outside the form of TOOL-ROOT-4 stops `agent-layers-sync.sh` with exit status 1 and `dependency-check.sh` with exit status 2 (no verdict), before any Maven call. The message names the manifest and the line and says to run the sync of the instructions again at the same tag.
The scripts never fall back to the repository root for such a value, and they never use it in a path.

### TOOL-ROOT-22 — For the repository root the Java fragments render as their own text without application-root text, and every Java script runs the same command in the same directory
- **kind:** req
- **depends:** TOOL-ROOT-2, TOOL-ROOT-19, TOOL-ROOT-20, TOOL-ROOT-23

With an absent layout file, an absent key or `.`, the Java part of the managed block is the text of the fragments of `stack/java/ci/` with every `@app-root/` deleted and every app-root-only line removed (TOOL-ROOT-23), and that text is what the fragments carry without any application-root support. No Java job gains, loses or reorders a line.
Each of `agent-layers-sync.sh`, `dependency-check.sh` and `qodana-local.sh` then runs the same Maven or Docker command line, in the same directory, with the same arguments, prints the same lines and exits with the same status as for a project that has no layout file.

### TOOL-ROOT-23 — A fragment script line that ends with the comment `# @app-root-only` is kept for a non-root application root and removed for the repository root
- **kind:** req
- **depends:** TOOL-ROOT-17, TOOL-ROOT-18, TOOL-ROOT-19

For a non-root value `bootstrap.sh` deletes the comment and the spaces before it and replaces the token `@app-root/` of that line as TOOL-ROOT-17 states. For the repository root it deletes the whole line, its line break included. The vendored copy of the fragment keeps the marker.
After any run the `.gitlab-ci.yml` of the target holds no line that ends with the marker. The marker is read at the end of a line only, with or without a carriage return after it, and only when at least one space or tab stands before the `#`; a line without it is never removed.
It exists because the token alone cannot add a Maven option and still leave the root block unchanged: deleting `@app-root/` from an added option leaves the option behind.

### TOOL-ROOT-24 — With a non-root value `java-verify` builds the reactor whose root `pom.xml` lies in the application root, with Maven started in the repository root
- **kind:** req
- **depends:** TOOL-ROOT-17, TOOL-ROOT-22, TOOL-ROOT-23

The job runs no `cd`. The `mvn` command of the `verify` run receives the options of `MAVEN_CLI_OPTS` and then `-f <value>/pom.xml` as the last `-f`, so its command line is that of the repository root case plus `-f <value>/pom.xml`.
Maven's working directory is the repository root for every value. The cache `.m2/repository`, `MAVEN_OPTS` and the coverage extraction are the same for every value.

### TOOL-ROOT-25 — File options of `MAVEN_CLI_OPTS` keep their meaning relative to the repository root, and an explicit `-f` there stays in force
- **kind:** req
- **depends:** TOOL-ROOT-24

An option that names a file, such as `-s <settings>`, is resolved against the directory Maven is started in, the repository root, for every value of `appRoot`; the job never changes that directory.
The added `-f` comes after the project's own options. With two `-f` options Maven 3.9 uses the first one, so a project that sets `-f` or `--file` in `MAVEN_CLI_OPTS` keeps its own pom.

### TOOL-ROOT-26 — Maven 3.9 started in the repository root with `-f <value>/pom.xml` finds the `.mvn/` directory of the application root, and falls back to the one of the repository root
- **kind:** info
- **depends:** TOOL-ROOT-24

The `mvn` launcher of Maven 3.9 looks for `.mvn/` from the directory of the pom named by `-f` upwards. With `.mvn/maven.config` in the application root, its options apply and `maven.multiModuleProjectDirectory` is the application root; with no `.mvn/` there, the one of the repository root is used.
What has to hold: the `.mvn/` directory lies in the application root, or above it. The statement is about the `mvn` launcher the job runs; it is not made for the Maven wrapper script or another launcher.

### TOOL-ROOT-27 — The `java-verify` reports, coverage line and merge request filter find the files of an application in a subfolder with the globs of the repository root case
- **kind:** req
- **depends:** TOOL-ROOT-22, VEN-STK-19, VEN-STK-20

The artifact glob `**/target/site/jacoco/` matches `app/target/site/jacoco/` and `app/<module>/target/site/jacoco/`, and the coverage step reads every `jacoco.csv` below the repository root, so the coverage line counts the modules of `app/`. The globs carry no token and are the same text for every value.
The filter paths `**/pom.xml`, `**/.mvn/**/*`, `**/settings*.xml` and the default `**/src/**/*` of `JAVA_VERIFY_SOURCE_INPUT` match files below `app/`, so a merge request that changes only such a file still runs `java-verify` and `java-agent-layers-check`.

### TOOL-ROOT-28 — The default of `agent-layers-sync.sh --pom` is the `pom.xml` of the application root
- **kind:** req
- **depends:** TOOL-ROOT-20, TOOL-ROOT-22, TOOL-ROOT-26, VEN-STK-3

Without `--pom`, a non-root value gives the default `<value>/pom.xml` and the repository root gives `./pom.xml`; an explicit `--pom` wins for every value. The script starts Maven in the current directory with `-f <pom>` as for the repository root, so the `.mvn/` rule of TOOL-ROOT-26 applies.
A missing default pom is the error `pom not found`, naming the path it looked for.

### TOOL-ROOT-29 — The agent layers are still written below the repository root's `.claude/stack/`, and the job line of `java-agent-layers-check` is the same for every value
- **kind:** req
- **depends:** TOOL-ROOT-20, TOOL-ROOT-22, TOOL-ROOT-28

The defaults of `--manifest`, `--target-root` and `--agent-layer-check` stay `.claude/instructions.yml`, `.claude/stack` and `.claude/stack/java/tooling/AgentLayerCheck.java`, relative to the current directory, so for an application in `app/` the layers land in `.claude/stack/<artifactId>/` of the repository root and never in `app/.claude/`.
The job runs `bash .claude/stack/java/tooling/agent-layers-sync.sh --check` with no application-root argument: the script finds the value itself (TOOL-ROOT-20).

### TOOL-ROOT-30 — `dependency-check.sh` starts Maven in the current directory and adds `-f <value>/pom.xml` to both of its Maven calls for a non-root value
- **kind:** req
- **depends:** TOOL-ROOT-20, TOOL-ROOT-22, VEN-DEPCHK-6

The plugin version evaluation and the `aggregate` call each get `-f <value>/pom.xml` after the arguments given after `--`, so an `-f` passed there wins as for the repository root. `--settings` and the other file options stay relative to the current directory.
For the repository root neither call gains an option.

### TOOL-ROOT-31 — The default report directory of `dependency-check.sh` and the artifact path of the job are `<value>/target` and `<value>/target/dependency-check-report.*`
- **kind:** req
- **depends:** TOOL-ROOT-17, TOOL-ROOT-22, TOOL-ROOT-30

Without `--report-dir` or `DEPENDENCY_CHECK_REPORT_DIR` the report directory is `<value>/target` for a non-root value and `target` for the repository root; an explicit setting wins and is relative to the current directory as before. The job writes the artifact path with the token `@app-root/`, so it is `target/dependency-check-report.*` for the repository root.
The NVD cache `.dependency-check-data` and the Maven repository `.m2/repository` stay in the repository root for every value.

### TOOL-ROOT-32 — `java-qodana` and `qodana-local.sh` scan the repository working tree and publish `qodana/` of the repository root for every value
- **kind:** req
- **depends:** TOOL-ROOT-22, VEN-QOD-11, VEN-QOD-12

Neither reads the application root. The job and the script give `qodana` the same project directory (the current directory), results directory and `--save-report` as for the repository root, so for an application in `app/` the report and the SARIF file are `qodana/report/` and `qodana/qodana.sarif.json` of the repository root, and the artifact path and the `REPORTS_ROOT` copy are unchanged.
The check of the dependency resolution (VEN-QOD-11, VEN-QOD-12) runs on the same files as before.

### TOOL-ROOT-33 — The verified-tree probe and skip scripts run in the repository root and write and read `verified-tree.env` there for every value
- **kind:** req
- **depends:** TOOL-ROOT-22, VEN-VTP-4

The probe compares the trees of the whole repository and takes no application root; its job line, the skip line a heavy job runs and the artifact path `verified-tree.env` are the same text for every value.

### TOOL-ROOT-34 — `qodana.yaml`, the project's CI files and the report files stay in the repository root, because the tool is run from there
- **kind:** info
- **depends:** TOOL-ROOT-1, TOOL-ROOT-32, TOOL-ROOT-33

Qodana reads `qodana.yaml` from the project directory it scans, and that directory is the repository root (TOOL-ROOT-32), so the file lies there, not in the application root; its `bootstrap:` step runs with `CI_PROJECT_DIR` set to that directory.
`.gitlab-ci.yml` and `.claude/` are the repository root's by TOOL-ROOT-1. The CI cache paths `.m2/repository` and `.dependency-check-data`, the Qodana results `qodana/` and `verified-tree.env` stay there too, because artifact and cache paths are relative to the job's project directory.

### TOOL-ROOT-35 — The dependency-check suppression file and Maven settings files are never moved or given a path by the layer
- **kind:** info
- **depends:** TOOL-ROOT-30

The parent POM names the suppression file by the relative name `dependency-check-suppressions.xml`. `dependency-check.sh` starts Maven in the repository root for every value and passes no suppression path, so a consumer keeps the file where its own pom resolves that name and the layer neither copies nor edits it.
A Maven settings file named in `MAVEN_CLI_OPTS`, `DEPENDENCY_CHECK_SETTINGS` or `--settings` is a path relative to the repository root, the directory Maven is started in.

### TOOL-ROOT-36 — `stack/java/README.md` names the `appRoot` setting once, in the section that describes the variables of `java-verify`
- **kind:** req
- **depends:** TOOL-ROOT-1, TOOL-ROOT-24, TOOL-ROOT-25

The paragraph names `.claude/project-layout.json` and its `appRoot` key, says that Maven is started in the repository root with `-f <value>/pom.xml`, that file options of `MAVEN_CLI_OPTS` stay relative to the repository root, and that the Java scripts read the value from the `# app-root:` line of the manifest. The other documents of the Java layer name no second copy of this text.

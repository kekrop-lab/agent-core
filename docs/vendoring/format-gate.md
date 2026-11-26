### VEN-FMT-1 — `agent-core-parent` declares the Spotless Maven plugin as an active build plugin, so every child inherits the format gate
- **kind:** req
- **depends:** VEN-DEPCHK-7

The `<build><plugins>` section of `pom.xml` (not `pluginManagement`) carries the Spotless Maven plugin configured with google-java-format, so a child project that names `agent-core-parent` as its parent has the format gate active with no declaration of its own. This differs from the `dependency-check-maven` entry (VEN-DEPCHK-7), which is managed and inert until a consumer invokes it.

### VEN-FMT-2 — The gate formats Java sources with google-java-format in the AOSP style and leaves Javadoc untouched
- **kind:** req
- **depends:** VEN-FMT-1

The Spotless configuration of the parent uses `googleJavaFormat` with style `AOSP` (4-space indent, 100 columns), import ordering and unused-import removal as google-java-format does, `reflowLongStrings` off and `formatJavadoc` set to false. Javadoc blocks are therefore never reflowed or rewrapped: a structured block (fact IDs, lists, a line wider than 120 columns) is byte-for-byte unchanged by `mvn spotless:apply`.

### VEN-FMT-3 — The formatter accepts the Java 25 syntax a consumer writes
- **kind:** req
- **depends:** VEN-FMT-2, VEN-FMT-8

`mvn spotless:apply` followed by `spotless:check` is clean on a source using Java 25 syntax: a module import declaration, a flexible constructor body with a statement before `super(...)`, an unnamed variable `_`, a record pattern in a `switch` and a compact source file with an instance `main`. This holds on a build JVM of 21 or newer, where the parent selects google-java-format 2.0.0 (VEN-FMT-8). The default google-java-format 1.28.0 of a JDK 17 build cannot parse a module import declaration, and a JDK 17 build cannot compile that syntax either.

### VEN-FMT-4 — The Spotless `check` goal is bound to the default lifecycle, so `mvn verify` fails on an unformatted file and names it
- **kind:** req
- **depends:** VEN-FMT-1

The parent binds the `check` goal of the Spotless plugin to a phase that precedes or is `verify` of the default lifecycle. On a tree with a file that differs from the formatter's output, `mvn verify` ends in BUILD FAILURE and the Spotless message names that file. The fix is `mvn spotless:apply`, after which `mvn verify` passes the gate again.

### VEN-FMT-5 — The Spotless plugin version and the google-java-format version are exact properties with working defaults in the parent
- **kind:** req
- **depends:** VEN-FMT-1, VEN-FMT-6, VEN-DEPCHK-8

The `<properties>` of `pom.xml` declares `spotless.version` for the Spotless plugin and `google-java-format.version` for the formatter, each with an exact default and never a version range, following the `dependency-check.version` pattern of VEN-DEPCHK-8. The default of `google-java-format.version` is 1.28.0, the newest release that runs on a JDK 17 build JVM. A consumer bumps either property by redeclaring it in its own pom, with no new agent-core tag needed. `spotless.check.skip` is declared there with the default `false` (VEN-FMT-6).

### VEN-FMT-8 — On a build JVM of 21 or newer a profile raises the google-java-format version to 2.0.0 with the same AOSP settings
- **kind:** req
- **depends:** VEN-FMT-2, VEN-FMT-5

A profile of `pom.xml` activated by a build JVM of 21 or newer sets `google-java-format.version` to the exact version 2.0.0, which needs Java 21 and which Spotless refuses on an older JVM. Style AOSP, `reflowLongStrings` off and `formatJavadoc` off are unchanged, so only the formatter release differs between the two build JVMs.

### VEN-FMT-6 — A consumer may switch the format check off only by redeclaring the `spotless.check.skip` property, an escape hatch and not the adoption path
- **kind:** req
- **depends:** VEN-FMT-4

Setting `spotless.check.skip` to `true` in the consumer's own pom (or on the command line) skips the `check` goal of VEN-FMT-4, and nothing else of the parent's build. The documented way to adopt the gate on an existing tree is to run `mvn spotless:apply` once over the whole tree, not to leave the property set.

### VEN-FMT-7 — Where the format gate is active, formatting, line width, wrapping and import order are not review findings and the Coder and QA run `mvn spotless:apply` before every commit
- **kind:** info
- **depends:** VEN-FMT-4, VEN-FMT-6

The gate is active in a consumer whose parent is `agent-core-parent` at the version that introduces it or later and where `spotless.check.skip` is not set. There the formatter, not a reviewer, decides formatting, line width, wrapping and import order, and the Coder and QA format the tree with `mvn spotless:apply` before each commit. In a consumer where the gate is not active, these remain open to review.

### VEN-FMT-9 — The parent's own build is not exempt from the format gate and passes it
- **kind:** req
- **depends:** VEN-FMT-1, VEN-FMT-4

`mvn verify` and `mvn deploy` on the parent `pom.xml` itself, as the publishing of the parent to the Maven registry runs them, execute the Spotless `check` goal like any child build. They end in BUILD SUCCESS, because a `pom`-packaging build with no Java sources has nothing to format. The publishing build does not set `spotless.check.skip`.

### VEN-FMT-10 — The 1.28.0 and 2.0.0 formatter releases may format the same source differently, so a build JVM moved across 21 reformats once
- **kind:** info
- **depends:** VEN-FMT-5, VEN-FMT-8

The output of google-java-format 1.28.0, the default on a build JVM older than 21, may differ from the output of 2.0.0, which a build JVM of 21 or newer selects. A consumer whose build JVM crosses that boundary can therefore see the format check fail on a tree formatted under the other release, and fixes it once with `mvn spotless:apply`. Local runs and CI of one project use the same build JVM line, or the formatter version redeclared the same in both.

### VEN-FMT-11 — The gate works end to end on a JDK 17 build with the default formatter version
- **kind:** req
- **depends:** VEN-FMT-4, VEN-FMT-5

On a JDK 17 build JVM and the default google-java-format 1.28.0 of VEN-FMT-5, `mvn spotless:apply` formats a child tree, `mvn verify` ends in BUILD SUCCESS on the formatted tree, and `mvn verify` ends in BUILD FAILURE naming the file on a mis-formatted one (VEN-FMT-4).

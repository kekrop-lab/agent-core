# Java Stack — Publishing an Agent Layer

Describes how a Java library ships its own framework/library-specific agent rules as a separate
Maven artifact next to its jar — never inside the jar itself, so the rules never leak into
application runtime. **The producer needs no agent-core Maven artifact at all** — no `<parent>`,
no plugin resolved from agent-core's own registry. Both the producer and the consumer already
vendor agent-core's `.claude/` (that is what "vendoring `stack/java`" means), so everything the
producer needs to build and check its own layer already ships there.

## Why this exists

Some agent rules are specific to one library or framework, not to agent-core's own portable
vocabulary, and change in lockstep with the library's own behavior. Duplicating them by hand into
every consumer, or growing a dedicated stack layer inside agent-core for a private or
framework-specific library, both keep the rules out of step with the code they describe. Instead,
the library publishes its own rules next to its jar, at the exact version a consumer's `pom.xml`
already pins — a consumer picks them up through its own dependency version, with no second version
to track.

## Why the parent-POM route is gone

Earlier revisions of this document made the parent-POM published by this repository
(`maven-parent.md`) the only supported way to build the zip — an opt-in profile a consumer module
switched on. That profile was removed, for four reasons:

1. **Every build had to resolve agent-core's own private Package Registry** — a hard dependency for
   a library that has nothing else to do with agent-core.
2. **It leaked into the library's own consumers** through the deployed pom's `<parent>` chain.
3. **Maven allows exactly one `<parent>`.** A library with its own root/corporate parent, or one
   that wants `spring-boot-starter-parent`, had to restructure its build just to gain this feature.
4. **Build config and the agent-core version became coupled** for no reason connected to the
   layer's own content.

The replacement below needs no `<parent>`, no registry, and no coupling to agent-core's own
release cadence beyond the two vendored files a producer's own `.claude/` already carries.

## What gets published

* A separate artifact at the same `groupId:artifactId:version` as the library's own jar — classifier
  `agent-layer`, type `zip`. Never inside the jar itself.
* Zip root: `index.md`, in exactly the same role-table format as any `stack/<name>/index.md`
  (`role | file | when`), plus every file it names. A single file may serve more than one role.
* An optional compatibility marker naming the minimum agent-core vocabulary version the layer's
  content assumes — see "Compatibility marker" below.

## Enabling packaging: two vendored files, referenced by path

Add to the module's own `<build><plugins>` — this fragment is the whole recipe, ready to paste
(only the `groupId`/`artifactId` above it and the version numbers are yours to fill in; every path
below is exactly as vendored, never edited):

```xml
<build>
  <plugins>
    <!--
      Runs FIRST, at validate (the earliest lifecycle phase): fails the build with a plain
      "Some required files are missing: <path>" message naming BOTH vendored paths below,
      before exec-maven-plugin ever gets a chance to mis-launch one of them as a class name.
      This is what turns a wrongly-resolved ${maven.multiModuleProjectDirectory} (see "The
      .mvn/ requirement" below) into a clear, actionable failure instead of a Java-launcher
      ClassNotFoundException.
    -->
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-enforcer-plugin</artifactId>
      <version>3.5.0</version>
      <executions>
        <execution>
          <id>agent-layer-vendored-files-exist</id>
          <phase>validate</phase>
          <goals><goal>enforce</goal></goals>
          <configuration>
            <rules>
              <requireFilesExist>
                <files>
                  <file>${maven.multiModuleProjectDirectory}/.claude/stack/java/agent-layer-assembly.xml</file>
                  <file>${maven.multiModuleProjectDirectory}/.claude/stack/java/tooling/AgentLayerCheck.java</file>
                </files>
              </requireFilesExist>
            </rules>
            <fail>true</fail>
          </configuration>
        </execution>
      </executions>
    </plugin>
    <!--
      Runs BEFORE packaging (prepare-package, the phase immediately before package): a broken
      layer never reaches the assembly step below, and never gets published. AgentLayerCheck.java
      needs no compilation of its own -- `java <file>.java` is a JEP 330 single-file source-launch,
      any JDK 11+.
    -->
    <plugin>
      <groupId>org.codehaus.mojo</groupId>
      <artifactId>exec-maven-plugin</artifactId>
      <version>3.5.0</version>
      <executions>
        <execution>
          <id>agent-layer-check</id>
          <phase>prepare-package</phase>
          <goals><goal>exec</goal></goals>
          <configuration>
            <executable>java</executable>
            <arguments>
              <argument>${maven.multiModuleProjectDirectory}/.claude/stack/java/tooling/AgentLayerCheck.java</argument>
              <argument>${project.basedir}/src/agent-layer</argument>
            </arguments>
          </configuration>
        </execution>
      </executions>
    </plugin>
    <!--
      Attaches the zip at package. The descriptor's own <id>agent-layer</id> is what gives the
      attached artifact its classifier -- no <classifier> configuration needed here.
    -->
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-assembly-plugin</artifactId>
      <version>3.7.1</version>
      <executions>
        <execution>
          <id>agent-layer-package</id>
          <phase>package</phase>
          <goals><goal>single</goal></goals>
          <configuration>
            <descriptors>
              <descriptor>${maven.multiModuleProjectDirectory}/.claude/stack/java/agent-layer-assembly.xml</descriptor>
            </descriptors>
          </configuration>
        </execution>
      </executions>
    </plugin>
  </plugins>
</build>
```

Nothing above names agent-core as a `groupId`/`artifactId`/`<parent>`/registry anywhere — the two
paths are the only coupling to agent-core at all, and both point at files this module's own
`.claude/` already carries once `stack/java` is vendored (`bootstrap.sh --layers ...,stack/java`).
The `maven-enforcer-plugin` execution checks the SAME two paths the other two plugins reference — it
adds no third path to keep in sync, only an earlier, clearer failure for the one case where they
resolve wrongly.

## Why by path, not a copy

`${maven.multiModuleProjectDirectory}/.claude/stack/java/agent-layer-assembly.xml` and
`.../tooling/AgentLayerCheck.java` are referenced **by path, never copied** into the module's own
tree. A copy drifts silently from the vendored original the moment agent-core ships a fix to
either file — the module keeps building against the STALE copy, with no signal that a newer,
corrected version exists, until someone happens to notice the two differ. Referencing the vendored
path directly means the next `bootstrap.sh` re-vendor updates the check and the descriptor with no
hand edit on the producer's side at all.

## The `.mvn/` requirement — measured, not assumed

`${maven.multiModuleProjectDirectory}` is the property both vendored paths depend on, and it does
**not** always resolve to the project's true top-level directory. Measured directly (Maven 3.9.12,
JDK 25/17, Windows and via `-f`/`cd` from a genuine multi-module reactor — every case below
produced the stated result, run twice to confirm):

* **Building at the project's own root** (`mvn package` from that directory, or `mvn -f
  <root>/pom.xml package`) resolves `${maven.multiModuleProjectDirectory}` to that root directory
  correctly — **with or without** a `.mvn/` directory present there. A single-module project (no
  reactor at all) is exactly this case: its own root is trivially its own "multi-module project
  directory", so a library with no reactor needs nothing extra at all.
* **Building a module directly** — `mvn -f <module>/pom.xml package` from OUTSIDE the reactor
  root, or `cd <module> && mvn package` — is where it matters. With **no `.mvn/` directory** at the
  true reactor root, `${maven.multiModuleProjectDirectory}` resolves to the **module's own
  directory** instead of the true root. Both vendored paths above then point one level too low, and
  the module's own `.claude/` does not exist there (only the true root has it) — the build fails
  with the `maven-enforcer-plugin` execution's own clean, actionable message, at `validate` (the
  earliest phase), before `exec-maven-plugin` or `maven-assembly-plugin` ever run:
  ```
  [ERROR] Rule 0: org.apache.maven.enforcer.rules.files.RequireFilesExist failed with message:
  [ERROR] Some required files are missing:
  [ERROR] <module-dir>/.claude/stack/java/agent-layer-assembly.xml
  [ERROR] <module-dir>/.claude/stack/java/tooling/AgentLayerCheck.java
  ```
  Measured directly (Maven 3.9.12): both missing paths are named exactly as the enforcer rule
  resolved them — under the module's own directory, not the true root — which is itself the tell
  that `${maven.multiModuleProjectDirectory}` resolved wrongly. **Before this rule existed** (the
  shape this section used to document), the check step (`exec-maven-plugin`, bound to
  `prepare-package`) was the one that failed instead, and its failure was an opaque Java-launcher
  error with no mention of `agent-layer`, `.mvn/` or "descriptor" anywhere: the `java` executable,
  given a `.java` path that does not exist at the resolved (wrong) location, cannot source-launch it
  and instead tries to load it as a class name, producing `Could not find or load main class
  <mangled-path>` / `ClassNotFoundException: <mangled-path>`. The enforcer rule runs strictly
  earlier in the build (`validate`, before `prepare-package`) and checks the identical two paths, so
  that opaque failure is no longer reached in an ordinary build.
* **The fix, measured to work**: add an **empty** `.mvn/` directory (nothing needs to be inside
  it) at the reactor's true root. With it present, `-f <module>/pom.xml` and `cd <module> && mvn`
  both resolve `${maven.multiModuleProjectDirectory}` to the true root correctly, the enforcer rule
  finds both vendored files exactly where it expects them, and the build proceeds exactly as it
  does from the root itself.

**Consequence for a multi-module producer:** if your build is ever invoked pointed at a module
directly (a common CI shape) rather than always from the aggregator root, keep a `.mvn/` directory
at your reactor's true root — most multi-module Maven projects already have one for unrelated
reasons (`.mvn/maven.config`, `.mvn/jvm.config`, the Maven Wrapper). If a build that points at a
module directly fails at `validate` with `maven-enforcer-plugin`'s "Some required files are
missing" naming a path under the MODULE's own `.claude/` rather than the reactor root's, this is the
cause: add the empty `.mvn/` directory at the true root.

## Rule: a failed check must block publishing

Binding `AgentLayerCheck.java` into the build itself, before packaging, is *how* this is enforced
mechanically — a consumer publishing via CI must not have a publish path (a separate script, a
different Maven profile, a `-Dmaven.test.skip`-style escape) that reaches `mvn deploy` without this
execution having run and passed. A broken layer must never reach a registry. The
`maven-enforcer-plugin` execution above is bound the same way, one phase earlier — it fails the
whole build, not merely a warning, whenever either vendored path cannot be found.

## Directory layout

Fixed convention, not configurable: `src/agent-layer/` at the module's own root, alongside
`src/main/`. Everything under it becomes the zip's own root — `src/agent-layer/index.md` becomes the
zip's own `index.md`, `src/agent-layer/foo.md` becomes the zip's own `foo.md`, and the same for any
subdirectory underneath.

## `index.md` format and authoring rules

Same shape as any `stack/<name>/index.md`: a role table (`role | file | when`) naming every file a
role reads, `when: always` or `when: on-demand: <trigger>`. Refer to agent-core's own portable
concepts (roles, labels, the workflow contract) **by name**, never restate their definitions — a
reader already has agent-core's own vendored files loaded. Content here is the library's own
knowledge — schema or API conventions, migration rules, anything a role needs that agent-core cannot
know because the library is not agent-core's own dependency.

## Build-time sanity check

`stack/java/tooling/AgentLayerCheck.java` — the single source of this check (vendored to
`.claude/stack/java/tooling/AgentLayerCheck.java`; a consumer-side sync script also calls this
same file, never a separate re-implementation of its logic) — fails, before any zip is written,
when:

* the directory the check is pointed at does not exist, or carries no `index.md`;
* `index.md`'s own role table names a file that is not actually present under that directory;
* `index.md` declares the compatibility marker (below) more than once, declares one that does not
  match its required form exactly, or declares one after the role table's own header row.

A layer that would unpack into a broken role table, or an ambiguous/malformed compatibility claim,
is never published — the build fails naming exactly what is wrong, rather than shipping a zip a
consumer's own sync step would fail to resolve or trust.

Run directly (the exact invocation `exec-maven-plugin` above uses under the hood):

```
java AgentLayerCheck.java <layer-dir>
```

`AgentLayerCheck.java`'s own header comment is this tool's authoritative CLI reference — including
a second mode, `--marker-only`, that reports ONLY the compatibility marker (its version, or its
absence) machine-readably on stdout, skipping the file-completeness checks above. That mode exists
for a caller (the consumer-side sync script, `agent-layers.md`) that already trusts a layer's file
completeness — enforced by THIS check, in its ordinary mode, at the producer's own publish time —
and only needs the marker's value to compare against its own agent-core pin, without re-parsing
`index.md` itself.

<!-- id: compatibility-marker -->
## Compatibility marker

Optional. At most **one** line, **anywhere in `index.md` before the role table's own header row**
(the `| role | file | when |` line) — never relying on an "index.md always starts with a
machine-facing comment" assumption, which nothing requires of a third-party layer's own `index.md` —
matching **exactly**:

```
<!-- agent-core-min-version: vX.Y.Z -->
```

**The version uses the `vX.Y.Z` form — with the leading `v` — never the bare `X.Y.Z` form.** This is
the same spelling already used everywhere agent-core's own version is recorded machine-readably:
`.claude/instructions.yml`'s own `tag:` field, and every vendored file's own `VENDORED from
agent-core@vX.Y.Z` header. Matching that spelling here, rather than inventing a second one, means a
future consumer-side check can compare this marker's value directly against that same `tag:` field
with no format translation of its own.

States the minimum agent-core version whose vocabulary (roles, labels, the review/QA closure model)
the layer's own content assumes. Picking that value up at sync time (comparing it against a
consumer's own vendored version) is not this layer's own job — nothing here enforces it beyond the
shape check above; this spelling is fixed so a future consumer-side check has one format to read.
The packaging build DOES reject a malformed, duplicated, or wrongly-positioned marker outright (see
"Build-time sanity check" above) — a library author gets the shape error at build time, not at some
later, unrelated consumer's sync step.

Example, in a library's own `src/agent-layer/index.md`:

```
<!-- machine-facing: auto-read by every role's SKILL.md#start rule. -->
<!-- agent-core-min-version: v2.8.0 -->
# <Library> — Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
```

(The `machine-facing` line above is this repository's own `stack/*/index.md` convention, kept here
only because a role table usually wants one — it is not itself required by this layer's own
packaging or the marker's position rule; only the marker's own line, and its position before the
role table's header row, is checked.)

## What this recipe deliberately does not decide

* Which files a layer actually contains, or their content — that is the library's own subject
  matter.
* How a consumer picks the layer up (a sync script, a `.claude/instructions.yml` entry, a committed
  `.claude/stack/<artifactId>/` copy) — a separate, consumer-side concern (`agent-layers.md`).
* Which exact `exec-maven-plugin`/`maven-assembly-plugin` versions a producer pins beyond the ones
  shown above — those are ordinary, independently-versioned plugins on Maven Central; pin whichever
  current release your own build otherwise standardizes on.

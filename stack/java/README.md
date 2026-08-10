# Java Stack — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/java` into a
consumer, not for a role at work time — a role reads `index.md` (the machine-facing routing table)
and the individual `*.md` files it points at instead. See `core/skills/<role>/SKILL.md` §"Project
Patterns" for the generic, stack-agnostic auto-read rule that makes `index.md` load.

## Prerequisites this stack assumes

* **Maven or Gradle**, plus a JDK — the reactor/module layout and which build tool is a
  project-specific choice, but a Java-stack project needs one of them (`devops.md`).
* **Docker**, plus the **Qodana linter image** the project pins — required only for the IDE-inspection
  gate at merge/freeze/release checkpoints, not for everyday work (`qodana.md`, `build-gates.md`).
* **JUnit 5 (Jupiter) and AssertJ** as project test dependencies — the testing constraints in
  `testing.md` assume both are on the classpath; Mockito is assumed available too, for the narrow
  infrastructure-boundary mocking it permits.

## What this layer contains

Six stack-specific content files, each an instance of a portable `core/` contract for one role; one
executable CI job fragment (Task #105); plus the two plug-in files this README belongs to:

| file | portable counterpart it instances |
|---|---|
| `testing.md` | the `qa`/`coder`/`reviewer` test-stack, unit/integration split and execution-oracle contract |
| `build-gates.md` | the `devops`/Architect compiler-gate, surefire/failsafe and version-single-sourcing template |
| `maven-parent.md` | consuming agent-core's own published parent POM: `<parent>`, registry resolution, the Spring Boot BOM-import constraint (Task #107) |
| `qodana.md` | the `devops`/Architect IDE-inspection gate, Docker-on-Windows mechanics |
| `devops.md` | the `devops` role's build-tool facts and file-ownership boundary |
| `tech-writer.md` | the `tech-writer` role's doc-comment format and contract vocabulary |
| `ci/java-verify.yml` | this layer's own CI verify-gate job (`java-verify`, Task #105) — routed to `devops` via `index.md` like any other content file, AND separately discovered and spliced into a consumer's `.gitlab-ci.yml` by `bootstrap.sh`, like any other `<layer>/ci/*.yml` fragment (`docs/reference.md`) — the one file here that is both read by a role and executed by CI |
| `index.md` | machine-facing role → file routing table (see above) — auto-read |
| `README.md` | this file — human-facing, never auto-read |

No renames: the six content files keep the names and shapes they already have (or, for `maven-parent.md`,
the name it was created with); `index.md` only routes to them. `ci/java-verify.yml` is additionally
discovered and spliced by `bootstrap.sh` itself (`docs/reference.md`, "The layer seam") — a mechanism
that walks `<layer>/ci/*.yml` directly and does not go through `index.md` at all, so the `index.md` row
for it is purely for a role's own reading, same as any other row.

## What stays project-specific

Every file above states, in its own opening paragraph, exactly which facts it does NOT carry: which
pom/module a project actually has, which Qodana image and baseline it pins, its exact
release-verification recipe, its own execution-oracle detail beyond the Java/Maven-generic testing
rules. Those facts belong in the consumer's own `.claude/skills/<role>/project_patterns.md` — this
layer is deliberately silent on them. A consumer vendoring this layer still fills in
`project_patterns.md` per role; the auto-read rule only removes the hand-wiring that used to be needed
to connect a role to these files in the first place.

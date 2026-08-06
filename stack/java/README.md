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

Five stack-specific content files, each an instance of a portable `core/` contract for one role, plus
the two plug-in files this README belongs to:

| file | portable counterpart it instances |
|---|---|
| `testing.md` | the `qa`/`coder`/`reviewer` test-stack and execution-oracle facts |
| `build-gates.md` | the `devops`/Architect compiler-gate and version-single-sourcing template |
| `qodana.md` | the `devops`/Architect IDE-inspection gate, Docker-on-Windows mechanics |
| `devops.md` | the `devops` role's build-tool facts and file-ownership boundary |
| `tech-writer.md` | the `tech-writer` role's doc-comment format and contract vocabulary |
| `index.md` | machine-facing role → file routing table (see above) — auto-read |
| `README.md` | this file — human-facing, never auto-read |

No renames: the five content files keep the names and shapes they already have; `index.md` only routes
to them.

## What stays project-specific

Every file above states, in its own opening paragraph, exactly which facts it does NOT carry: which
pom/module a project actually has, which Qodana image and baseline it pins, its exact
release-verification recipe, its own execution-oracle detail beyond the Java/Maven-generic testing
rules. Those facts belong in the consumer's own `.claude/skills/<role>/project_patterns.md` — this
layer is deliberately silent on them. A consumer vendoring this layer still fills in
`project_patterns.md` per role; the auto-read rule only removes the hand-wiring that used to be needed
to connect a role to these files in the first place.
